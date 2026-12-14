import type { ExecutionAccessMode } from './types.ts';

export function executionAccessMode(value: unknown): ExecutionAccessMode {
  if (value !== 'restricted' && value !== 'full-access') throw new Error('执行权限必须为受限或完全访问');
  return value;
}

export function codexExecutionAccess(mode: ExecutionAccessMode, tools: boolean) {
  executionAccessMode(mode);
  return mode === 'full-access'
    ? { sandbox: 'danger-full-access', approvalPolicy: 'never' }
    : { sandbox: 'workspace-write', approvalPolicy: tools ? 'on-request' : 'never' };
}
