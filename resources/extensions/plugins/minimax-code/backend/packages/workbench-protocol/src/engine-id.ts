import type { CoreId } from '../../core-sdk/src/core-registry.ts';

/** Syntax only. Installation, caller scope and model support are verified at use. */
export function isEngineId(value: unknown): value is CoreId {
  return (
    typeof value === 'string' &&
    /^[a-z][a-z0-9-]{0,62}$/.test(value) &&
    !['auto', 'constructor', 'prototype', 'null', 'undefined', 'default'].includes(value)
  );
}
