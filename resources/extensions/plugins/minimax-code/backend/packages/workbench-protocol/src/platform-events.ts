import type { ToolSchema } from './tool-schema.ts';
export const activityTopic = 'workbench.activity.changed';
export type EventScopeKind = 'owner' | 'organization' | 'conversation';
export type EventInterest = { topic: string; version: number; scope: EventScopeKind };
export type EventPublication = EventInterest & { delivery: 'durable' | 'signal'; schema: ToolSchema };
export type EventManifest = {
  subscribes?: readonly EventInterest[];
  publishes?: readonly EventPublication[];
};
export type EventRequest = { topic: string; version: number; cursor?: string };
export type EventSelection = { organizationId?: string; conversationId?: string };
export type PlatformEventRecord = {
  id: string;
  type: string;
  organizationId?: string;
  conversationId?: string;
  taskId?: string;
  kind?: 'task.changed' | 'progress.changed' | 'run.finished' | 'run.reconciled';
  taskStatus?: string;
  cursor?: string;
  payload?: unknown;
};
export type PlatformEventFrame = EventSelection & {
  type: 'snapshot' | 'changed' | 'reset';
  topic: string;
  version: number;
  cursor: string;
  records: PlatformEventRecord[];
};
export type EventSubscriber = (frame: PlatformEventFrame) => void | Promise<void>;
export type EventLease = (() => void) & { readonly signal: AbortSignal };
export type BackendEvents = {
  subscribe(request: EventRequest & EventSelection, consume: EventSubscriber): EventLease;
  consumeGranted(
    request: { topic: string; version: number; consumer: string; scope?: 'organization'|'conversation' },
    consume: (frame:PlatformEventFrame & {readonly grantEpoch?:string})=>void|Promise<void>
  ): () => void;
  publish(
    request: Omit<EventRequest, 'cursor'> & EventSelection & { eventKey: string; payload: unknown }
  ): void;
};
export const customTopicPattern = /^extension\/([a-z][a-z0-9._-]{0,63})\/([a-z][a-z0-9._-]{0,63})$/;
