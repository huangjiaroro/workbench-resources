import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '../../../../dependencies/yaml/2.9.1/node_modules/yaml/dist/index.js';
import { instructionDigest } from '../../core-sdk/src/harness.ts';
import type { GeneralHarness } from '../../core-sdk/src/types.ts';

const outputStyleName = 'Workbench General';

export function projectGeneralOutputStyle(directory: string, harness: GeneralHarness): string {
  const source = harness.baseInstructions;
  if (harness.mode !== 'general' || typeof source !== 'string' ||
      instructionDigest(source) !== harness.digest)
    throw new Error('Claude Code 通用指令与任务快照不一致');

  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  if (!frontmatter || !source.slice(frontmatter[0].length).trim())
    throw new Error('Claude Code 通用 Output Style 模板无效');
  const metadata = parse(frontmatter[1]!);
  if (!metadata || metadata.name !== outputStyleName ||
      metadata['keep-coding-instructions'] !== false)
    throw new Error('Claude Code 通用 Output Style 模板无效');

  // Project settings are the only settings source that Workbench enables.
  for (const part of ['.claude', 'output-styles']) {
    directory = join(directory, part);
    const entry = lstatSync(directory, { throwIfNoEntry: false });
    if (!entry) mkdirSync(directory, { mode: 0o700 });
    else if (!entry.isDirectory()) throw new Error('Claude Code 通用 Output Style 目录冲突');
  }
  const path = join(directory, 'workbench-general.md');
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) writeFileSync(path, source, { flag: 'wx', mode: 0o600 });
  else if (!entry.isFile() || !readFileSync(path).equals(Buffer.from(source)))
    throw new Error('Claude Code 通用 Output Style 文件与任务快照不一致');
  return outputStyleName;
}
