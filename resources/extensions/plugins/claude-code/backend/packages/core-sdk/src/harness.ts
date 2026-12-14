import { createHash } from 'node:crypto';
import type { GeneralHarness } from './types.ts';

export function instructionDigest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
export function createGeneralHarness(baseInstructions: string): GeneralHarness {
  if (!baseInstructions.trim()) throw new Error('引擎 General 指令为空');
  return { mode: 'general', digest: instructionDigest(baseInstructions), baseInstructions };
}
