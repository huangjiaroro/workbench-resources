export const coreIds = ['codex', 'antigravity', 'claude-code', 'minimax-code'] as const;
export type BuiltinCoreId=typeof coreIds[number];
export type ExternalEngineId=string & {readonly __externalEngine:unique symbol};
export type CoreId=BuiltinCoreId|ExternalEngineId;
export type EngineId=CoreId;
export const coreChoices=['auto',...coreIds] as const;
export type CoreChoice='auto'|CoreId;
/** Built-in transport dispatch only. Never use a syntactic ID as execution authority. */
export function isCoreId(value:unknown):value is BuiltinCoreId{return typeof value==='string'&&(coreIds as readonly string[]).includes(value);}
export {isEngineId} from '../../workbench-protocol/src/engine-id.ts';
