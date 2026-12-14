import { statSync } from 'node:fs';

export function clientRevision(command: string): string {
  try {
    const stat = statSync(command);
    return [command, stat.size, stat.mtimeMs].join(':');
  } catch {
    return 'missing';
  }
}
export function assertPinnedClient(command: string, expected?: string): void {
  if (expected !== undefined && clientRevision(command) !== expected)
    throw new Error('引擎客户端已变更，请重新发送任务；未自动切换客户端。');
}

/** Revision snapshots identify the exact executable as well as its observed bytes. */
export function pinnedClientCommand(revision?: string): string | undefined {
  if (revision === undefined || revision === 'missing') return;
  const command = /^([\s\S]+):\d+:-?\d+(?:\.\d+)?$/.exec(revision)?.[1];
  if (!command) throw new Error('引擎客户端修订无效');
  return command;
}
