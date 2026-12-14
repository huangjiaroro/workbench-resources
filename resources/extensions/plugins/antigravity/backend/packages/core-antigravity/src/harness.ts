import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { instructionDigest } from '../../core-sdk/src/harness.ts';
import type { GeneralHarness } from '../../core-sdk/src/types.ts';

export function generalAgent(harness: GeneralHarness) {
  const nameLine = /^name: workbench-general$/m;
  if (harness.mode !== 'general' || typeof harness.baseInstructions !== 'string' ||
      instructionDigest(harness.baseInstructions) !== harness.digest ||
      !nameLine.test(harness.baseInstructions))
    throw new Error('Antigravity 通用 Agent 指令与任务快照不一致');

  const name = `workbench-general-${harness.digest.slice(0, 16)}`;
  return { name, source: harness.baseInstructions.replace(nameLine, `name: ${name}`) };
}

/** AGY discovers the selected agent in both the ACP cwd and the worker workspace. */
export function projectGeneralAgent(root: string, agent: ReturnType<typeof generalAgent>): void {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  let directory = root;
  for (const part of ['.agents', 'agents', agent.name]) {
    directory = join(directory, part);
    const entry = lstatSync(directory, { throwIfNoEntry: false });
    if (entry) {
      if (!entry.isDirectory()) throw new Error(`Antigravity 通用 Agent 目录冲突：${directory}`);
    } else {
      mkdirSync(directory, { mode: 0o700 });
    }
  }
  const path = join(directory, 'agent.md');
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) writeFileSync(path, agent.source, { flag: 'wx', mode: 0o600 });
  else if (!entry.isFile() || !readFileSync(path).equals(Buffer.from(agent.source)))
    throw new Error(`Antigravity 通用 Agent 文件与任务快照不一致：${path}`);
}
