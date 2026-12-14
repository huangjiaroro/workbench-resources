import {
  VoiceDraft,
  VOICE_DICTATION_SECONDS,
  type VoiceCreate,
  type VoiceInputSnapshot,
  type VoiceMode,
} from '../../shared/voice-input.ts';
import type { SendMessageInput, SendMessageResult } from '../../backend/packages/workbench-protocol/src/index.ts';
import type { VoiceMedia } from './voice-media.ts';
const createRequestId=()=>crypto.randomUUID();

export interface VoiceApi {
  status(): Promise<{ available: boolean; error?: string | null }>;
  create(input: VoiceCreate): Promise<VoiceInputSnapshot>;
  ready(id: string): Promise<VoiceInputSnapshot>;
  read(id: string): Promise<VoiceInputSnapshot>;
  utterance(id: string, input: { utteranceId: string; text: string }): Promise<SendMessageResult>;
  stop(id: string, cancel: boolean): Promise<unknown>;
}
export type VoiceView = {
  state: 'idle' | 'starting' | 'listening' | 'stopping';
  mode: VoiceMode;
  seconds: number;
  notice: string;
  error: boolean;
  muted: boolean;
  speaking: boolean;
  lastUser: string;
  lastReply: string;
  recipient: string;
  phase: VoiceStartupPhase | null;
};
export type VoiceStartupPhase = 'checking' | 'microphone' | 'negotiating' | 'connecting' | 'handoff';
export const voicePhaseLabels: Record<VoiceStartupPhase, string> = {
  checking: '检查语音服务',
  microphone: '准备麦克风',
  negotiating: '认证并协商语音',
  connecting: '连接语音网络',
  handoff: '完成语音交接',
};
export const idleVoiceView: VoiceView = {
  state: 'idle',
  mode: 'dictation',
  seconds: 0,
  notice: '',
  error: false,
  muted: false,
  speaking: false,
  lastUser: '',
  lastReply: '',
  recipient: '',
  phase: null,
};
type Recording = {
  id: string;
  mode: VoiceMode;
  media: VoiceMedia;
  draft: VoiceDraft;
  started: number;
  requested: boolean;
  parts: Map<string, string>;
  currentId: string;
  partial: string;
  sent: Set<string>;
  delegations: Map<string, string>;
  replies: Set<string>;
  queue: { id: string; text: string }[];
  sending: Promise<void>;
  pendingSpeech: boolean;
  remoteSpeaking: boolean;
  muted: boolean;
  timer?: ReturnType<typeof setInterval>;
  poll?: ReturnType<typeof setTimeout>;
  stop?: Promise<void>;
  startup?: ReturnType<typeof setTimeout>;
};
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
type MediaFactory = (
  event: (value: Record<string, any>) => void,
  fail: (message: string) => void
) => VoiceMedia;

/** One captured conversation owns each connection. Unknown submissions are never automatically retried. */
export class VoiceController {
  readonly #scope: string;
  readonly #api: VoiceApi;
  readonly #media: MediaFactory;
  readonly #draft: (text: string) => void;
  readonly #view: (view: VoiceView) => void;
  readonly #complete: (caret: number) => void;
  #recording?: Recording;
  #disposed = false;
  #state: VoiceView = { ...idleVoiceView };
  constructor(
    scope: string,
    api: VoiceApi,
    media: MediaFactory,
    onDraft: (text: string) => void,
    onView: (view: VoiceView) => void,
    onComplete: (caret: number) => void = () => {}
  ) {
    this.#scope = scope;
    this.#api = api;
    this.#media = media;
    this.#draft = onDraft;
    this.#view = onView;
    this.#complete = onComplete;
  }
  get active(): boolean {
    return !!this.#recording;
  }
  #current(r: Recording) {
    return !this.#disposed && this.#recording === r;
  }
  #update(values: Partial<VoiceView>): void {
    this.#state = { ...this.#state, ...values };
    if (!this.#disposed) this.#view(this.#state);
  }
  async start(
    mode: VoiceMode,
    text: string,
    start: number,
    end: number,
    recipient: { id: string; name: string; execution?: SendMessageInput['execution'] } | null
  ): Promise<void> {
    if (this.#disposed || this.active || !this.#scope) return;
    if (mode === 'call' && !recipient) {
      this.#update({ notice: '请选择当前对话的负责人或员工', error: true });
      return;
    }
    let recording: Recording;
    try {
      const media = this.#media(
        (event) => this.#event(recording, event),
        (message) => this.#fail(recording, message)
      );
      recording = {
        id: createRequestId(),
        mode,
        media,
        draft: new VoiceDraft(text, start, end),
        started: 0,
        requested: false,
        parts: new Map(),
        currentId: '',
        partial: '',
        sent: new Set(),
        delegations: new Map(),
        replies: new Set(),
        queue: [],
        sending: Promise.resolve(),
        pendingSpeech: false,
        remoteSpeaking: false,
        muted: false,
      };
    } catch (error) {
      this.#update({ notice: reason(error), error: true });
      return;
    }
    const r = recording;
    this.#recording = r;
    this.#update({
      ...idleVoiceView,
      state: 'starting',
      phase: 'checking',
      mode,
      recipient: recipient?.name ?? '',
    });
    r.startup = setTimeout(() => {
      if (this.#current(r))
        this.#fail(
          r,
          (this.#state.phase ? voicePhaseLabels[this.#state.phase] : '语音启动') + '超时，连接已停止，请重试'
        );
    }, 90_000);
    try {
      const status = await this.#api.status();
      if (!status.available) throw new Error(status.error ?? 'Codex 语音暂不可用');
      if (!this.#current(r)) return;
      this.#update({ phase: 'microphone' });
      const offer = await r.media.offer();
      if (!this.#current(r)) return;
      this.#update({ phase: 'negotiating' });
      r.requested = true;
      let snapshot = await this.#api.create({
        id: r.id,
        conversationId: this.#scope,
        mode,
        offer,
        ...(mode === 'call' ? { employeeId: recipient!.id, execution: recipient!.execution } : {}),
      });
      if (!this.#current(r)) {
        await this.#api.stop(r.id, true).catch(() => {});
        return;
      }
      const deadline = Date.now() + 40_000;
      while (snapshot.state === 'starting' && this.#current(r)) {
        if (Date.now() > deadline) throw new Error('等待语音认证和建连超时，请检查网络后重试');
        await delay(300);
        if (!this.#current(r)) return;
        snapshot = await this.#api.read(r.id);
      }
      if (!this.#current(r)) return;
      if (snapshot.state !== 'negotiated' || !snapshot.answer)
        throw new Error(snapshot.error ?? '语音连接未就绪');
      this.#update({ phase: 'connecting' });
      await r.media.connect(snapshot.answer);
      if (!this.#current(r)) {
        r.media.close();
        return;
      }
      this.#update({ phase: 'handoff' });
      snapshot = await this.#api.ready(r.id);
      const readyDeadline = Date.now() + 10_000;
      while (snapshot.state === 'negotiated' && this.#current(r)) {
        if (Date.now() > readyDeadline) throw new Error('语音控制连接交接超时，未开启麦克风');
        await delay(100);
        snapshot = await this.#api.read(r.id);
      }
      if (!this.#current(r)) return;
      if (snapshot.state !== 'listening') throw new Error(snapshot.error ?? '语音控制连接交接失败');
      this.#poll(r);
      await r.media.capture();
      if (!this.#current(r)) {
        r.media.close();
        return;
      }
      r.started = Date.now();
      clearTimeout(r.startup);
      this.#update({ state: 'listening', phase: null });
      r.timer = setInterval(() => {
        if (!this.#current(r)) return;
        const seconds = Math.floor((Date.now() - r.started) / 1000);
        this.#update({ seconds });
        if (r.mode === 'dictation' && seconds >= VOICE_DICTATION_SECONDS) void this.stop();
      }, 250);
    } catch (error) {
      if (this.#current(r)) this.#fail(r, reason(error));
    }
  }
  #text(r: Recording): void {
    if (r.mode === 'dictation') {
      const text = [...r.parts.values(), ...(r.partial ? [r.partial] : [])].join('\n');
      this.#draft(r.draft.insert(text));
    }
  }
  #final(r: Recording, id: string, text: string): void {
    if (!id || !text.trim()) return;
    r.parts.set(id, text);
    if (!r.currentId || r.currentId === id) r.partial = '';
    this.#text(r);
    this.#update({ lastUser: text });
    if (r.mode !== 'call' || r.sent.has(id)) return;
    r.sent.add(id);
    r.sending = r.sending
      .then(async () => {
        if (!this.#current(r)) return;
        await this.#api.utterance(r.id, { utteranceId: id, text });
        if (this.#current(r)) this.#update({ notice: '已发送给' + this.#state.recipient + '，正在等待回复' });
      })
      .catch(() => {
        this.#fail(r, '本句发送未确认，转写已保留。请先在当前聊天核实，勿重复发送。');
      });
  }
  #event(r: Recording, event: Record<string, any>): void {
    if (!r || !this.#current(r)) return;
    if (event.type === 'error') {
      this.#fail(r, '语音服务返回错误，已保留文字；已接受的工作继续执行');
      return;
    }
    if (event.type === 'turn.created' && event.turn?.role === 'user') {
      r.currentId = String(event.turn.id);
    }
    if (event.type === 'turn.created' && event.turn?.role === 'assistant') {
      r.remoteSpeaking = true;
      if (!r.pendingSpeech) r.media.output(false);
    }
    if (event.type === 'input_transcript.added') {
      r.media.output(false);
      this.#update({ speaking: false });
      if (r.parts.has(r.currentId)) {
        r.partial = '';
        r.currentId = '';
      }
      r.partial += String(event.item?.text ?? '');
      this.#text(r);
      this.#update({ lastUser: r.partial });
    }
    if (event.type === 'delegation.created' && event.item?.target === 'client') {
      const item = event.item;
      const id = String(item.user_bidi_turn_id ?? item.id);
      const text = Array.isArray(item.content)
        ? item.content
            .filter((part: any) => part.type === 'input_text')
            .map((part: any) => part.text)
            .join('')
        : '';
      r.delegations.set(id, String(item.id));
      this.#final(r, id, text);
      if (r.mode === 'dictation')
        this.#context(
          r,
          'commentary',
          'Dictation only. The transcript was saved as an editable draft. Do not speak or perform any task.',
          String(item.id)
        );
    }
    if (event.type === 'turn.done' && event.turn?.role === 'user')
      this.#final(r, String(event.turn.id), String(event.turn.transcript ?? ''));
    if (event.type === 'turn.done' && event.turn?.role === 'assistant') {
      r.media.output(false);
      r.pendingSpeech = false;
      r.remoteSpeaking = false;
      this.#update({ speaking: false });
      this.#speak(r);
    }
  }
  #context(r: Recording, channel: 'commentary' | 'speakable', text: string, delegation?: string): void {
    // The v3 protocol limits each context append to 500 UTF-8 bytes.
    const characters = [...text];
    for (let offset = 0; offset < characters.length; offset += 120)
      r.media.send({
        type: delegation ? 'delegation.context.append' : 'session.context.append',
        ...(delegation ? { delegation_item_id: delegation } : {}),
        channel,
        content: [{ type: 'input_text', text: characters.slice(offset, offset + 120).join('') }],
      });
  }
  #speak(r: Recording): void {
    if (!this.#current(r) || r.mode !== 'call' || r.pendingSpeech || r.remoteSpeaking || !r.queue.length)
      return;
    const reply = r.queue.shift()!;
    r.pendingSpeech = true;
    const ids = [...r.delegations.values()];
    const delegation = ids[ids.length - 1];
    this.#update({ lastReply: reply.text, speaking: true, notice: '' });
    r.media.output(true);
    this.#context(r, 'speakable', reply.text, delegation);
  }
  #poll(r: Recording): void {
    r.poll = setTimeout(async () => {
      if (!this.#current(r)) return;
      try {
        const snapshot = await this.#api.read(r.id);
        if (!this.#current(r)) return;
        if (snapshot.state !== 'listening') throw new Error(snapshot.error ?? '语音连接已结束');
        for (const reply of snapshot.replies)
          if (!r.replies.has(reply.id)) {
            r.replies.add(reply.id);
            r.queue.push(reply);
          }
        this.#speak(r);
        this.#poll(r);
      } catch (error) {
        this.#fail(r, reason(error));
      }
    }, 1_000);
  }
  mute(): void {
    const r = this.#recording;
    if (!r || r.mode !== 'call') return;
    r.muted = !r.muted;
    r.media.mute(r.muted);
    this.#update({ muted: r.muted });
  }
  interrupt(): void {
    const r = this.#recording;
    if (!r) return;
    r.media.output(false);
    r.queue = [];
    this.#update({ speaking: false, notice: '已停止当前播报，工作仍在继续' });
  }
  stop(): Promise<void> {
    const r = this.#recording;
    if (!r) return Promise.resolve();
    return (r.stop ??= this.#stop(r, false, false));
  }
  cancel(): Promise<void> {
    const r = this.#recording;
    return r ? (r.stop ??= this.#stop(r, true, true)) : Promise.resolve();
  }
  async #stop(r: Recording, cancel: boolean, restore: boolean): Promise<void> {
    clearTimeout(r.startup);
    r.media.mute(true);
    r.media.output(false);
    this.#update({ state: 'stopping', speaking: false });
    if (!cancel && r.mode === 'dictation' && r.started) await delay(1_500);
    if (r.mode === 'call') {
      r.media.close();
      if (!cancel) await r.sending;
    }
    if (!this.#current(r)) return;
    clearInterval(r.timer);
    clearTimeout(r.poll);
    r.media.close();
    this.#recording = undefined;
    if (restore && r.mode === 'dictation') this.#draft(r.draft.original);
    if (r.requested) await this.#api.stop(r.id, cancel).catch(() => {});
    if (this.#disposed || this.#recording) return;
    this.#update({
      state: 'idle',
      phase: null,
      muted: false,
      notice: cancel
        ? '已取消录音'
        : r.mode === 'call'
          ? '通话已结束，已接受的工作继续执行'
          : '转写已保留，可编辑后发送',
    });
    if (r.mode === 'dictation')
      this.#complete(r.draft.start + [...r.parts.values(), r.partial].join('\n').trimEnd().length);
  }
  #fail(r: Recording, message: string): void {
    if (!r || !this.#current(r)) return;
    clearInterval(r.timer);
    clearTimeout(r.startup);
    clearTimeout(r.poll);
    r.media.close();
    this.#recording = undefined;
    if (r.requested) void this.#api.stop(r.id, true).catch(() => {});
    this.#update({ state: 'idle', phase: null, speaking: false, error: true, notice: message });
  }
  async dispose(): Promise<void> {
    const r = this.#recording;
    this.#disposed = true;
    this.#recording = undefined;
    if (!r) return;
    clearTimeout(r.startup);
    clearInterval(r.timer);
    clearTimeout(r.poll);
    r.media.close();
    if (r.requested) await this.#api.stop(r.id, true).catch(() => {});
  }
}
