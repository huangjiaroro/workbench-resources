import type {CoreExecutionConfig} from './types.ts';

/** Model and effort are turn choices; connection, authority and base instructions isolate native history. */
export function executionBoundary(config:CoreExecutionConfig){
  return {coreId:config.coreId,accessMode:config.accessMode,
    clientRevision:config.clientRevision??null,connection:config.connection??null,
    ...(config.enginePackageDigest ? {enginePackageDigest:config.enginePackageDigest} : {}),
    ...(config.harness ? { harness: { mode: config.harness.mode, digest: config.harness.digest } } : {})};
}
