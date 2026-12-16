import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { miniMaxCodeControl } from './control.ts';
import { ENGINE_PROVIDER_ABI, type EngineProvider } from '../../core-sdk/src/engine-provider.ts';
import { MiniMaxCodeAdapter } from './index.ts';

export const miniMaxCodeProvider: EngineProvider = Object.freeze({
  id: 'minimax-code',
  abi: ENGINE_PROVIDER_ABI,
  adapterVersion: '1.0.0',
  supportsEvidenceOnly: false,
  control: miniMaxCodeControl,
  get generalInstructions() {
    return readFileSync(new URL('./general.md', import.meta.url), 'utf8');
  },
  create: ({ command, runtimeRoot }) => new MiniMaxCodeAdapter(command, join(runtimeRoot, 'minimax-code')),
} satisfies EngineProvider);
