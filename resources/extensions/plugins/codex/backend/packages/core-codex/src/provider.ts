import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import {codexVoiceProvider} from './voice-input.ts';
import { codexControl } from './control.ts';
import { ENGINE_PROVIDER_ABI, type EngineProvider } from '../../core-sdk/src/engine-provider.ts';
import { CodexAdapter } from './index.ts';

/** Adapter package version is independent of the vendor CLI binary version. */
export const codexProvider: EngineProvider = Object.freeze({
  id: 'codex',
  abi: ENGINE_PROVIDER_ABI,
  adapterVersion: '1.0.0',
  supportsEvidenceOnly: true,
  supportsNativeFork: true,
  control: codexControl,
  voice:codexVoiceProvider,
  get generalInstructions() {
    return readFileSync(new URL('./general.md', import.meta.url), 'utf8');
  },
  create: ({ command, runtimeRoot }) => new CodexAdapter(command, join(runtimeRoot, 'codex-app-server')),
} satisfies EngineProvider);
