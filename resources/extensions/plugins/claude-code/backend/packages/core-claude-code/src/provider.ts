import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { claudeCodeControl } from './control.ts';
import { ENGINE_PROVIDER_ABI, type EngineProvider } from '../../core-sdk/src/engine-provider.ts';
import { ClaudeCodeAdapter } from './index.ts';

export const claudeCodeProvider: EngineProvider = Object.freeze({
  id: 'claude-code',
  abi: ENGINE_PROVIDER_ABI,
  adapterVersion: '1.0.0',
  supportsEvidenceOnly: true,
  control: claudeCodeControl,
  get generalInstructions() {
    return readFileSync(new URL('./general.md', import.meta.url), 'utf8');
  },
  create: ({ command, runtimeRoot, connectionSource, maxProcesses }) =>
    new ClaudeCodeAdapter(command, join(runtimeRoot, 'claude-code'), connectionSource, {
      maxProcesses,
      maxIdle: Math.min(2, maxProcesses - 1),
    }),
} satisfies EngineProvider);
