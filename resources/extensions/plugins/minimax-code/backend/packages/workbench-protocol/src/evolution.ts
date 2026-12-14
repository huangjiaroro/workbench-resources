import type { CoreId } from '../../core-sdk/src/core-registry.ts';

export type EvolutionModel = { coreId: CoreId | 'auto'; model: string | null; reasoningEffort: string | null };
export type EvolutionSettings = {
  knowledge: boolean;
  capability: boolean;
  insight: EvolutionModel;
  integration: EvolutionModel;
  insightCount: number;
  integrationCount: number;
  issueCount: number;
  waitHours: number;
  dailyRuns: number;
  maintenanceOrganizationId: string | null;
  embeddingConnectionId: string | null;
  revision: number;
};
export type EvolutionKind = 'insight' | 'integration' | 'maintenance';
export type EvolutionRun = {
  id: string;
  kind: EvolutionKind;
  status: 'running' | 'completed' | 'failed';
  reason: string;
  organizationId: string;
  input: unknown;
  result: unknown;
  error: string | null;
  taskId: string | null;
  createdAt: string;
  updatedAt: string;
};
export type EvolutionAdoption = { id: string; from: string; to: string; at: string; rolledBackAt?: string; history?: EvolutionAdoption[] };
export type EvolutionIssue = {
  id: string;
  organizationId: string;
  title: string;
  observation: string;
  status: 'open' | 'investigating' | 'observing' | 'resolved' | 'dismissed';
  sources: unknown[];
  taskId: string | null;
  conclusion: string;
  adoption: EvolutionAdoption | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
export type SessionBranch = {
  id: string;
  runId: string;
  title: string;
  mode: 'native' | 'reconstructed';
  messages: { role: 'user' | 'assistant'; text: string; at: string }[];
  updatedAt: string;
};
