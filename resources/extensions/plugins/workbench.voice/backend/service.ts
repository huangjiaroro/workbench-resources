import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {ConversationHost,ConversationCaller as CallerContext} from './packages/core-sdk/src/conversation-host.ts';
import {
  canonicalJson,
  parseSendMessage,
  WorkbenchError,
  type SendMessageInput,
} from './packages/workbench-protocol/src/index.ts';
import {
  voiceInputActive,
  VOICE_TRANSPORT_INSTRUCTIONS,
  type VoiceCreate,
  type VoiceInputSnapshot,
} from '../shared/voice-input.ts';
import type {VoiceProvider,VoiceRuntime,VoiceConnector,VoiceConnectionStage} from './packages/core-sdk/src/voice-provider.ts';


type Entry = {
  snapshot: VoiceInputSnapshot;
  caller: CallerContext;
  execution?: SendMessageInput['execution'];
  connector: VoiceConnector;
  lease: ReturnType<ConversationHost['bindControl']>;
  hash: string;
  startedAt: string;
  finishedAt?: string;
  clock: number;
  timings: Partial<
    Record<
      | VoiceConnectionStage
      | 'created'
      | 'negotiated'
      | 'negotiated_read'
      | 'ready_requested'
      | 'listening'
      | 'ended',
      number
    >
  >;
  touched: number;
  taskIds: Set<string>;
  replies: Set<string>;
  closing?: Promise<void>;
  detaching?: Promise<void>;
};
type Factory = (
  command: string,
  directory: string,
  trace: (stage: VoiceConnectionStage) => void
) => VoiceConnector;
const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const bad = (text: string) => new WorkbenchError('invalid_voice_input', text, 400);
const owner = (caller: CallerContext) => caller.kind + ':' + caller.id;
function writeReceipt(path:string,record:unknown){writeFileSync(path+'.tmp',JSON.stringify(record,null,2)+'\n',{mode:0o600});renameSync(path+'.tmp',path);}

/** Voice media owns no business tools. Every call utterance uses the normal durable send transaction. */
export class VoiceInputService {
  readonly #commands: ConversationHost;
  readonly #directory: string;
  readonly #command: () => string;
  readonly #factory?: Factory;
  readonly #provider?:()=>VoiceProvider|undefined;
  readonly #runtimeRoot:string;
  readonly #fixture: boolean;
  #runtime?: VoiceRuntime;
  readonly #entries = new Map<string, Entry>();
  readonly #timer: ReturnType<typeof setInterval>;
  #closed = false;
  #probe?: { command: string; at: number; available: boolean; version: string | null; error: string | null };
  constructor(
    commands:ConversationHost,
    directory: string,
    command: () => string,
    factory?: Factory,
    provider?:()=>VoiceProvider|undefined,
    runtimeRoot=join(directory,'runtime')
  ) {
    this.#commands = commands;
    this.#directory = directory;
    this.#command = command;
    this.#fixture = !!factory;
    this.#runtimeRoot=runtimeRoot;
    this.#provider=provider;
    this.#factory=factory;
    mkdirSync(join(this.#directory, 'records'), { recursive: true, mode: 0o700 });
    this.#timer = setInterval(() => {
      void this.#runtime?.retireChangedAccount().catch(() => {});
      for (const entry of this.#entries.values()) {
        if (!voiceInputActive(entry.snapshot.state)) continue;
        try {
          if (entry.connector.isCurrent?.() === false) throw new Error('语音登录状态或进程已改变');
          entry.lease.check();
          if (Date.now() - entry.touched > 30_000) throw new Error('语音窗口已断开');
        } catch {
          void this.#end(entry, 'failed', '语音连接或访问授权已结束；已经接受的工作继续执行');
        }
      }
    }, 5_000);
    this.#timer.unref();
  }
  recoverInterrupted(): void {
    for (const name of readdirSync(join(this.#directory, 'records'))) {
      if (!name.endsWith('.json')) continue;
      const path = join(this.#directory, 'records', name);
      try {
        const record = JSON.parse(readFileSync(path, 'utf8'));
        if(!record||typeof record!=='object'||Array.isArray(record)||record.schemaVersion!==2||record.id!==name.slice(0,-5)||!['starting','negotiated','listening','stopping','completed','cancelled','failed'].includes(record.state))throw Error('Unrecognized voice receipt');
        if (['starting', 'negotiated', 'listening', 'stopping'].includes(record.state)) {
          record.state = 'failed';
          record.finishedAt = new Date().toISOString();
          record.errorCode = 'voice_interrupted';
          writeReceipt(path,record);
        }
      } catch(error) {
        const failure=new WorkbenchError('voice_recovery_failed','语音回执恢复失败，原件已保留：'+name+'；'+(error instanceof Error?error.message:String(error)),409);failure.cause=error;throw failure;
      }
    }
  }
  status() {
    if(!this.#fixture&&!this.#provider?.())return {available:false,version:null,error:'语音提供方未安装或已停用'};
    const command = this.#command();
    if (!this.#probe || this.#probe.command !== command || Date.now() - this.#probe.at > 300_000) {
      const status=this.#fixture?{available:true,version:'fixture',error:null}:
        this.#provider?.()?.status(command,this.#directory)??{available:false,version:null,error:'语音提供方未安装或已停用'};
      this.#probe={command,at:Date.now(),...status};
    }
    return {
      available: !this.#closed && this.#probe.available,
      version: this.#probe.version,
      error: this.#probe.error,
    };
  }
  create(caller: CallerContext, value: unknown): VoiceInputSnapshot {
    if (this.#closed) throw new WorkbenchError('voice_unavailable', '语音服务已关闭', 503);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('无效的语音连接');
    const input = value as VoiceCreate;
    if (
      Object.keys(input).some(
        (key) => !['id', 'conversationId', 'mode', 'offer', 'employeeId', 'execution'].includes(key)
      ) ||
      !validId(input.id) ||
      !validId(input.conversationId) ||
      !['dictation', 'call'].includes(input.mode) ||
      typeof input.offer !== 'string' ||
      !input.offer.startsWith('v=0') ||
      input.offer.length > 100_000
    )
      throw bad('无效的语音连接参数');
    this.#commands.authorize(caller, input.conversationId, 'control');
    const hash = createHash('sha256').update(canonicalJson(input)).digest('hex');
    const existing = this.#entries.get(input.id);
    if (existing) {
      if (owner(existing.caller) !== owner(caller) || existing.hash !== hash)
        throw new WorkbenchError('voice_conflict', '语音连接编号已用于其他输入', 409);
      return this.read(caller, input.id);
    }
    if (existsSync(join(this.#directory, 'records', input.id + '.json')))
      throw new WorkbenchError('voice_conflict', '该语音连接已结束，请重新连接', 409);
    if (input.mode === 'call') {
      if (!validId(input.employeeId)) throw bad('请选择当前对话的负责人或员工');
      if (
        !this.#commands
          .members(caller,input.conversationId)
          .some((member) => member.employeeId === input.employeeId)
      )
        throw new WorkbenchError('not_authorized', '通话对象已不在当前组织中', 403);
      parseSendMessage({
        requestKey: 'voice-check',
        employeeId: input.employeeId,
        text: 'voice',
        execution: input.execution,
      });
    } else if (input.employeeId !== undefined || input.execution !== undefined)
      throw bad('语音输入不接受执行配置');
    const status = this.status();
    if (!status.available) throw new WorkbenchError('voice_unavailable', status.error ?? '语音暂不可用', 503);
    if (this.#entries.size >= 64)
      for (const [id, entry] of this.#entries) {
        if (!voiceInputActive(entry.snapshot.state)) this.#entries.delete(id);
        if (this.#entries.size < 64) break;
      }
    const snapshot: VoiceInputSnapshot = {
      id: input.id,
      conversationId: input.conversationId,
      employeeId: input.employeeId ?? null,
      mode: input.mode,
      state: 'starting',
      answer: null,
      error: null,
      replies: [],
      accepted: [],
    };
    const clock = performance.now();
    const timings: Entry['timings'] = { created: 0 };
    const lease=this.#commands.bindControl(caller,input.conversationId);
    let entry: Entry;
    try {entry = {
      snapshot,
      lease,
      caller,
      execution: input.execution,
      hash,
      startedAt: new Date().toISOString(),
      clock,
      timings,
      touched: Date.now(),
      connector: this.#connect(this.#command(), join(this.#runtimeRoot,'voice-input',input.id), (stage) => {
        timings[stage] ??= Math.round((performance.now() - clock) * 100) / 100;
        // Diagnostic writes must not interrupt a successful media connection.
        try {
          this.#record(entry);
        } catch {
          /* Normal state writes report storage failures. */
        }
      }),
      taskIds: new Set(),
      replies: new Set(),
    };
    this.#record(entry);
    }catch(error){lease.release();throw error;}
    this.#entries.set(input.id, entry);
    lease.signal?.addEventListener('abort',()=>{void this.#end(entry,'failed','语音授权已结束');},{once:true});
    void entry.connector
      .connect(input.offer,VOICE_TRANSPORT_INSTRUCTIONS)
      .then(async (answer) => {
        if (!voiceInputActive(snapshot.state)) return;
        entry.lease.check();
        snapshot.answer = answer;
        snapshot.state = 'negotiated';
        this.#mark(entry, 'negotiated');
        this.#record(entry);
      })
      .catch((error) =>
        this.#end(
          entry,
          'failed',
          error instanceof Error && error.message.includes('codex login')
            ? error.message
            : '语音建连失败，请检查 ChatGPT 登录、网络和语音额度'
        )
      );
    return structuredClone(snapshot);
  }
  #connect(command:string,directory:string,trace:(stage:VoiceConnectionStage)=>void){
    if(this.#factory)return this.#factory(command,directory,trace);
    const provider=this.#provider?.();if(!provider)throw new WorkbenchError('voice_unavailable','语音提供方未安装或已停用',503);
    this.#runtime??=provider.createRuntime(this.#runtimeRoot);
    return provider.createConnector(command,directory,trace,this.#runtime);
  }
  assertCanDeactivate(){if([...this.#entries.values()].some(e=>voiceInputActive(e.snapshot.state)))throw new WorkbenchError('voice_busy','请先结束语音连接',409);}
  ready(caller: CallerContext, id: string): VoiceInputSnapshot {
    const entry = this.#entry(caller, id);
    if (entry.snapshot.state === 'negotiated' && !entry.detaching) {
      this.#mark(entry, 'ready_requested');
      entry.detaching = entry.connector
        .detach()
        .then(() => {
          if (entry.snapshot.state !== 'negotiated') return;
          entry.lease.check();
          entry.snapshot.state = 'listening';
          this.#mark(entry, 'listening');
          this.#record(entry);
        })
        .catch(() => this.#end(entry, 'failed', '语音控制连接未能正确交接，未开启麦克风'));
    }
    return structuredClone(entry.snapshot);
  }
  assertConversation(caller:CallerContext,id:string,cid:string){
    const entry=this.#entries.get(id);
    if(!entry||owner(entry.caller)!==owner(caller)||entry.snapshot.conversationId!==cid)
      throw new WorkbenchError('voice_not_found','语音连接不属于当前对话',404);
  }
  #entry(caller: CallerContext, id: string): Entry {
    const entry = this.#entries.get(id);
    if (!entry || owner(entry.caller) !== owner(caller))
      throw new WorkbenchError('voice_not_found', '语音连接不存在或已重启', 404);
    if (voiceInputActive(entry.snapshot.state) && entry.connector.isCurrent?.() === false) {
      void this.#end(entry, 'failed', '语音账号或进程已改变，请重新连接');
      throw new WorkbenchError('voice_unavailable', '语音账号或进程已改变，请重新连接', 409);
    }
    try {
      this.#commands.authorize(caller, entry.snapshot.conversationId, 'control');
      if(voiceInputActive(entry.snapshot.state))entry.lease.check();
    } catch (error) {
      void this.#end(entry, 'failed', '访问授权已结束');
      throw error;
    }
    entry.touched = Date.now();
    return entry;
  }
  read(caller: CallerContext, id: string): VoiceInputSnapshot {
    const entry = this.#entry(caller, id),
      snapshot = entry.snapshot;
    if (snapshot.state === 'negotiated' && entry.timings.negotiated_read === undefined) {
      this.#mark(entry, 'negotiated_read');
      this.#record(entry);
    }
    if (snapshot.mode === 'call' && snapshot.state === 'listening' && entry.taskIds.size) {
      for (const message of this.#commands.completedReplies(
        caller,snapshot.conversationId,
        snapshot.employeeId!,
        [...entry.taskIds]
      )) {
        if (!message.body.trim() || entry.replies.has(message.id)) continue;
        entry.replies.add(message.id);
        snapshot.replies.push({ id: message.id, text: message.body });
      }
      snapshot.replies = snapshot.replies.slice(-20);
    }
    return structuredClone(snapshot);
  }
  utterance(caller: CallerContext, id: string, value: unknown) {
    const entry = this.#entry(caller, id),
      snapshot = entry.snapshot;
    if (snapshot.mode !== 'call' || snapshot.state !== 'listening')
      throw new WorkbenchError('voice_conflict', '当前不是已连接的语音通话', 409);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('无效的语音消息');
    const input = value as { utteranceId: string; text: string };
    if (
      Object.keys(input).some((key) => !['utteranceId', 'text'].includes(key)) ||
      !validId(input.utteranceId) ||
      typeof input.text !== 'string' ||
      !input.text.trim() ||
      input.text.length > 20_000
    )
      throw bad('无效的语音消息');
    const requestKey =
      'voice:' + id + ':' + createHash('sha256').update(input.utteranceId).digest('hex').slice(0, 20);
    const accepted = this.#commands.send(caller, snapshot.conversationId, {
      requestKey,
      employeeId: snapshot.employeeId!,
      text: input.text,
      execution: entry.execution,
    });
    entry.taskIds.add(accepted.taskId);
    if (!snapshot.accepted.some((item) => item.requestKey === requestKey)) snapshot.accepted.push(accepted);
    this.#record(entry);
    return accepted;
  }
  stop(caller: CallerContext, id: string, cancel = false): VoiceInputSnapshot {
    const entry = this.#entry(caller, id);
    void this.#end(entry, cancel ? 'cancelled' : 'completed');
    return structuredClone(entry.snapshot);
  }
  #end(entry: Entry, state: VoiceInputSnapshot['state'], error?: string): Promise<void> {
    if (!voiceInputActive(entry.snapshot.state)) return entry.closing ?? Promise.resolve();
    entry.snapshot.state = state;
    entry.lease.release();
    entry.snapshot.answer = null;
    entry.snapshot.error = error ?? null;
    entry.finishedAt = new Date().toISOString();
    this.#mark(entry, 'ended');
    try {
      this.#record(entry);
    } catch {
      entry.snapshot.error = '语音回执无法保存，请检查应用数据目录';
    }
    entry.closing = entry.connector.close().catch(() => {
      entry.snapshot.error ??= '语音连接未确认释放';
    });
    return entry.closing;
  }
  #mark(entry: Entry, stage: keyof Entry['timings']): void {
    entry.timings[stage] ??= Math.round((performance.now() - entry.clock) * 100) / 100;
  }
  #record(entry: Entry): void {
    const { snapshot } = entry;
    const record = {
      schemaVersion: 2,
      id: snapshot.id,
      conversationId: snapshot.conversationId,
      employeeId: snapshot.employeeId,
      mode: snapshot.mode,
      caller: entry.caller,
      state: snapshot.state,
      startedAt: entry.startedAt,
      timingsMs: entry.timings,
      finishedAt: entry.finishedAt ?? null,
      inputHash: entry.hash,
      accepted: snapshot.accepted,
      errorCode: snapshot.error ? 'voice_failed' : null,
    };
    const path = join(this.#directory, 'records', snapshot.id + '.json');
    writeReceipt(path,record);
  }
  async releaseProvider(){this.assertCanDeactivate();await this.#runtime?.close();this.#runtime=undefined;this.#probe=undefined;}
  async close(): Promise<void> {
    this.#closed = true;
    clearInterval(this.#timer);
    await Promise.all([...this.#entries.values()].map((entry) => this.#end(entry, 'cancelled')));
    await this.#runtime?.close();
  }
  async forgetConversation(conversationId: string): Promise<void> {
    for (const [id, entry] of this.#entries)
      if (entry.snapshot.conversationId === conversationId) {
        if (voiceInputActive(entry.snapshot.state))
          throw new WorkbenchError('voice_busy', '请先结束这条对话的语音连接再删除', 409);
        await entry.connector.close();
        this.#entries.delete(id);
      }
  }
}
