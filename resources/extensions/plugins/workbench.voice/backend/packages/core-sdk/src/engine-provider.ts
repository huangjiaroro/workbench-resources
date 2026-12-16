import {isEngineId} from './core-registry.ts';
import type { CoreAdapter, CoreId } from './types.ts';
import type { EngineControl } from './engine-control.ts';

/** Native provider ABI; admission is performed by the host build or verified package loader. */
export const ENGINE_PROVIDER_ABI = 'workbench.engine-provider/1' as const;
export interface EngineProviderContext {
  readonly runtimeRoot: string;
  readonly command?: string;
  readonly maxProcesses: number;
  readonly connectionSource?: () => string;
}
export interface EngineProvider {
  readonly abi: typeof ENGINE_PROVIDER_ABI;
  readonly id: CoreId;
  readonly adapterVersion: string;
  /** A fork creates an independent native session from an exact recorded turn. */
  readonly supportsNativeFork?: boolean;
  /** Explicit support for restricted fresh background evidence turns. */
  readonly supportsEvidenceOnly?: boolean;
  readonly control: EngineControl;
  readonly generalInstructions?: string;
  readonly voice?:import('./voice-provider.ts').VoiceProvider;
  create(context: EngineProviderContext): CoreAdapter;
}
export function engineProviderRegistry(providers: readonly EngineProvider[]) {
  const entries = new Map<string, EngineProvider>();
  for (const provider of providers) {
    if (
      provider.abi !== ENGINE_PROVIDER_ABI ||
      !isEngineId(provider.id) ||
      !/^\d+\.\d+\.\d+$/.test(provider.adapterVersion) ||
      typeof provider.create !== 'function' ||
      (provider.supportsNativeFork !== undefined && typeof provider.supportsNativeFork !== 'boolean') ||
      (provider.supportsEvidenceOnly !== undefined && typeof provider.supportsEvidenceOnly !== 'boolean') ||
      typeof provider.control?.command !== 'function' ||
      typeof provider.control.probe !== 'function' ||
      typeof provider.control.login !== 'function' ||
      (provider.voice!==undefined && (typeof provider.voice?.status!=='function'||typeof provider.voice.createRuntime!=='function'||typeof provider.voice.createConnector!=='function'))
    )
      throw new Error('Unsupported engine provider ABI or version: ' + provider.id);
    if (entries.has(provider.id)) throw new Error('Duplicate engine provider: ' + provider.id);
    entries.set(provider.id, Object.freeze({ ...provider }));
  }
  return Object.freeze({
    get(id: string) {
      const provider = entries.get(id);
      if (!provider) throw new Error('Unsupported Core: ' + id);
      return provider;
    },
    list() {
      return [...entries.values()].map(({ id, abi, adapterVersion }) => ({ id, abi, adapterVersion }));
    },
  });
}
