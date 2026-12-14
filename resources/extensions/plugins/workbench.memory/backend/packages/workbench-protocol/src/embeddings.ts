export type EmbeddingAttempt = {
  startedAt: string;
  finishedAt?: string;
  status: 'running' | 'succeeded' | 'failed' | 'interrupted';
  errorCode?: string;
  errorText?: string;
  exitCode?: number | null;
  signal?: string | null;
};
export type EmbeddingCall = {
  id: string;
  caller: string;
  status: EmbeddingAttempt['status'];
  connectionId: string;
  connectionName: string | null;
  configRevision: string;
  pluginId: string;
  pluginVersion: string;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
};
export type MemoryEmbeddingSelection = {
  connectionId: string;
  configRevision: string;
  pluginId: string;
  pluginVersion: string;
  pluginDigest: string;
  capabilityId: string;
  indexKey: string;
};
