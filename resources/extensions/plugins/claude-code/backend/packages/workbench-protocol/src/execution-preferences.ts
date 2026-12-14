import type { CoreId, ModelSelection } from '../../core-sdk/src/types.ts';

export type ConversationCoreChoice = 'auto' | CoreId;
export type ConversationExecutionPreference = {
  core: ConversationCoreChoice;
  selections: Record<string, ModelSelection>;
};
export type SavedExecutionPreference = ConversationExecutionPreference & { revision: number };
export type ExecutionPreferenceChange =
  | { core: ConversationCoreChoice }
  | { employeeId: string; coreId: CoreId; selection: ModelSelection }
  | { initial: ConversationExecutionPreference };
export type ExecutionPreferenceUpdate = { revision: number } & ExecutionPreferenceChange;
export const selectionKey = (employeeId: string, coreId: CoreId) => JSON.stringify([employeeId, coreId]);
