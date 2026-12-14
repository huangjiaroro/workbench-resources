import type {RunUsage} from './token-usage.ts';

export const MAX_CONVERSATION_FRAME_BYTES = 1_000_000;
export const MAX_CONVERSATION_BATCH_BYTES = 2_000_000;
export type MessageDTO = {
  id: string; revision: number; authorKind: string; authorId: string | null;
  employeeId: string | null; employeeName: string | null; commandKey: string | null;
  body: string; bodyTruncated?: true; createdAt: string; updatedAt: string; phase: 'thinking' | 'commentary' | 'final_answer' | null;
  messageStatus: string; taskId: string | null; runId: string | null;
};
/** Offsets count UTF-8 bytes and are valid for one message revision. */
export type MessageBodyPage = {body: string; revision: number; nextOffset: number | null};
export type TaskSummary = {
  id: string; revision: number; conversationId: string; employeeId: string; employeeName: string; employeeAvatarKey:string;
  title: string; status: string; archivedAt: string | null; commandKey: string; parentTaskId: string | null; contextTaskId: string | null;
  coreId: string | null; executionConfigJson: string | null; errorText: string | null;
  createdAt: string; updatedAt: string; latestRunId: string | null;
  freshContext?: number;
};
export type RunSummary = {
  id: string; revision: number; taskId: string; attempt: number; coreId: string; status: string;
  startedAt: string; finishedAt: string | null; errorText: string | null;
  model?: string | null;
  usage?: RunUsage;
  /** The Run is active or still owns the reusable native context. */
  contextAvailable?: true;
};
export type PublicEvent = {id: string; sequence: number; taskId: string | null; kind: string; payloadJson: string; createdAt: string};
export type HistoryWindow = {messageCursor: string | null; taskCursor: string | null; activeTaskCursor: string | null};
export type ConversationData = {messages: MessageDTO[]; tasks: TaskSummary[]; runs: RunSummary[]; events: PublicEvent[]};
export type ConversationPage = ConversationData & {conversationId: string; snapshotSequence: number; cursor: string; history: HistoryWindow};
export type ConversationFrame = Partial<ConversationData> & {
  type: 'snapshot' | 'delta'; conversationId: string; sequence: number; fromSequence: number;
  cursor: string; part: number; complete: boolean; history?: HistoryWindow;
};
export type ConversationState = ConversationData & {
  conversationId: string; sequence: number; cursor: string | null; history: HistoryWindow;
};
export function emptyConversation(conversationId: string): ConversationState {
  return {conversationId, sequence: 0, cursor: null, history: {messageCursor: null, taskCursor: null, activeTaskCursor: null},
    messages: [], tasks: [], runs: [], events: []};
}
function merge<T extends {id: string; revision: number}>(old: T[], incoming: T[]): T[] {
  const items = new Map(old.map(item => [item.id, item]));
  for (const item of incoming) if (!items.has(item.id) || items.get(item.id)!.revision < item.revision) items.set(item.id, item);
  return [...items.values()];
}
function chronological(a:{createdAt:string;id:string},b:{createdAt:string;id:string}):number {
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
export function mergeConversation(state: ConversationState, data: ConversationData): ConversationState {
  const events = new Map(state.events.map(event => [event.sequence, event]));
  for (const event of data.events) events.set(event.sequence, event);
  const ordered = [...events.values()].sort((a,b) => a.sequence-b.sequence);
  const retained = new Map(ordered.slice(-500).map(event => [event.sequence,event]));
  const plans = new Map<string,PublicEvent>();
  const tasks = merge(state.tasks, data.tasks).sort(chronological);
  const runs = merge(state.runs, data.runs);
  const roots = new Set(tasks.filter(task => !task.parentTaskId).map(task => task.id));
  const activeRuns = new Set(runs.filter(run => ['dispatching','running'].includes(run.status)).map(run => run.id));
  const pendingTools = new Map<string, {start?:PublicEvent; latest:PublicEvent}>();
  for (const event of ordered) {
    if (event.taskId && roots.has(event.taskId) && ['task.paused','task.resumed','task.recovery_resumed'].includes(event.kind))
      retained.set(event.sequence,event);
    if (!['run.plan_updated','tool.started','tool.updated','tool.completed'].includes(event.kind)) continue;
    try {
      const payload = JSON.parse(event.payloadJson);
      if (typeof payload?.runId !== 'string') continue;
      if (event.kind === 'run.plan_updated') plans.set(payload.runId,event);
      else if (activeRuns.has(payload.runId) && typeof payload.callId === 'string') {
        const key = payload.runId + ':' + payload.callId;
        if (event.kind === 'tool.completed') pendingTools.delete(key);
        else pendingTools.set(key,{
          start: pendingTools.get(key)?.start ?? (event.kind === 'tool.started' ? event : undefined),
          latest: event,
        });
      }
    } catch { /* Malformed optional event metadata must not discard conversation messages. */ }
  }
  for (const {start,latest} of pendingTools.values()) {
    if (start) retained.set(start.sequence,start);
    retained.set(latest.sequence,latest);
  }
  for (const event of plans.values()) retained.set(event.sequence,event);
  return {...state, messages: merge(state.messages, data.messages).sort(chronological),
    tasks, runs,
    events: [...retained.values()].sort((a,b) => a.sequence-b.sequence)};
}
/** A batch becomes visible and advances its durable cursor only after all its parts arrive. */
export class ConversationReplica {
  state: ConversationState;
  private historyLoaded = false;
  private pending?: {frame: ConversationFrame; data: ConversationData; nextPart: number; bytes: number};
  constructor(conversationId: string) {this.state = emptyConversation(conversationId);}
  discardIncomplete(): void {this.pending = undefined;}
  page(page: ConversationPage, kind?: 'message'|'task'|'active'): void {
    if (page.conversationId !== this.state.conversationId) throw new Error('conversation_mismatch');
    // An older page can still contribute history, but its open tools might have since finished.
    const events = page.snapshotSequence >= this.state.sequence ? page.events :
      page.events.filter(event => event.kind !== 'tool.started' && event.kind !== 'tool.updated');
    this.state = mergeConversation(this.state, {...page,events});
    if(kind){
      this.historyLoaded=true;
      const field=kind==='message'?'messageCursor':kind==='task'?'taskCursor':'activeTaskCursor';
      this.state.history={...this.state.history,[field]:page.history[field]};
    }else if(!this.state.cursor&&!this.historyLoaded)this.state.history=page.history;
    // A history page never advances the subscription checkpoint.
  }
  accept(frame: ConversationFrame): boolean {
    if (frame.conversationId !== this.state.conversationId) throw new Error('conversation_mismatch');
    if (frame.sequence < this.state.sequence || frame.type === 'delta' && frame.sequence === this.state.sequence) return false;
    if(this.pending?.frame.cursor===frame.cursor && frame.part<this.pending.nextPart)return false;
    if (frame.part === 0) {
      if (frame.type === 'delta' && frame.fromSequence !== this.state.sequence) throw new Error('resync_required');
      this.pending = {frame, data: {messages: [], tasks: [], runs: [], events: []}, nextPart: 0, bytes: 0};
    }
    const pending = this.pending;
    if (!pending || pending.frame.cursor !== frame.cursor || pending.frame.type !== frame.type
      || pending.frame.sequence !== frame.sequence || pending.nextPart !== frame.part) throw new Error('incomplete_batch');
    pending.bytes += new TextEncoder().encode(JSON.stringify(frame)).byteLength;
    if (pending.bytes > MAX_CONVERSATION_BATCH_BYTES) {this.discardIncomplete(); throw new Error('batch_limit');}
    for (const kind of ['messages','tasks','runs','events'] as const) (pending.data[kind] as unknown[]).push(...frame[kind] ?? []);
    pending.nextPart++;
    if (!frame.complete) return false;
    const base = this.state;
    this.state = {...mergeConversation(base, pending.data), sequence: frame.sequence, cursor: frame.cursor,
      history: frame.type==='snapshot'&&this.historyLoaded?this.state.history:frame.history ?? pending.frame.history ?? this.state.history};
    this.discardIncomplete(); return true;
  }
}
