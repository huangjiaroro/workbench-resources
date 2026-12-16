import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { antigravityControl } from './control.ts';
import { ENGINE_PROVIDER_ABI, type EngineProvider } from '../../core-sdk/src/engine-provider.ts';
import { AntigravityAdapter } from './index.ts';

export const antigravityProvider: EngineProvider = Object.freeze({
  id: 'antigravity',
  abi: ENGINE_PROVIDER_ABI,
  adapterVersion: '1.0.0',
  supportsEvidenceOnly: true,
  control: antigravityControl,
  get generalInstructions() {
    return readFileSync(new URL('./general.md', import.meta.url), 'utf8');
  },
  create: ({ command, runtimeRoot }) =>
    new AntigravityAdapter(command, join(runtimeRoot, 'antigravity-pool')),
} satisfies EngineProvider);
