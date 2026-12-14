import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CoreRunInput } from './types.ts';

/** A bridge stays alive, but its credential exists only during one serialized turn. */
export class ToolLease {
  readonly path: string;
  #disposed = false;
  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.path = join(directory, `${randomUUID()}.json`);
  }
  activate(server: NonNullable<CoreRunInput['toolServer']>): void {
    if (this.#disposed) throw new Error('Workbench tool bridge is closed');
    const temporary = `${this.path}.tmp`;
    writeFileSync(temporary, JSON.stringify(server), { mode: 0o600 });
    renameSync(temporary, this.path);
  }
  revoke(): void { rmSync(this.path, { force: true }); }
  dispose(): void {
    this.#disposed = true;
    const temporary = `${this.path}.tmp`;
    writeFileSync(temporary, JSON.stringify({ closed: true }), { mode: 0o600 });
    renameSync(temporary, this.path);
  }
}
