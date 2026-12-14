import type { HostPlatform } from './contract.ts';
import { createRequire } from 'node:module';

// Development selects the host. Packaging replaces this entry with one static export.
const require = createRequire(import.meta.url);
const implementation: HostPlatform = require(
  process.platform === 'win32' ? './windows/index.ts' : './macos/index.ts'
);
export const {
  linkPackageDirectory,
  policyHookCommand,
  protectDataDirectory,
  ownedProcessOptions,
  signalProcess,
  processSnapshot,
  killProcessIdentities,
  platformWorkbenchTools,
  platformWorkbenchInstructions,
} = implementation;
