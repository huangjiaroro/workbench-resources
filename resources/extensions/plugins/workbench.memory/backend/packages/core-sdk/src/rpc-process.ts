import { type ChildProcessWithoutNullStreams } from 'node:child_process';
import { terminateOwnedProcess, spawnOwned as spawn } from './owned-process.ts';
import { mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { CoreTransportError } from './failure.ts';

export class CoreRpcError extends Error {
  readonly details: unknown;
  constructor(details: unknown) {
    super(JSON.stringify(details));
    this.details = details;
    this.name = 'CoreRpcError';
  }
}

export type Rpc = { id?: number | string; method?: string; result?: any; error?: unknown; params?: any };
type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; cleanup: () => void };
type Waiter = Pending & { matches: (message: Rpc, sequence: number) => boolean };
export type CoreRpcOptions = Readonly<{ env?: NodeJS.ProcessEnv; jsonrpc?: boolean; name: string }>;

/** One transport, with independent listeners and cancellation for each thread/turn. */
export class CoreRpcProcess {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<number, Pending>();
  readonly #notifications: Array<{ message: Rpc; sequence: number }> = [];
  readonly #waiters = new Set<Waiter>();
  readonly #observers = new Set<(message: Rpc) => void>();
  readonly #requestHandlers = new Set<(message: Rpc) => unknown | undefined>();
  readonly closed: Promise<void>;
  #nextId = 1;
  #sequence = 0;
  #stderr = '';
  #failure?: Error;
  #closing = false;
  readonly #jsonrpc: boolean;
  readonly #name: string;
  constructor(command: string, args: readonly string[], cwd: string, options: CoreRpcOptions) {
    this.#jsonrpc = options.jsonrpc === true;
    this.#name = options.name;
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    this.#child = spawn(command, [...args], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...options.env },
      detached: process.platform !== 'win32',
    });
    this.closed = new Promise((resolve) => this.#child.once('close', () => resolve()));
    this.#child.stdin.on('error', (error) => this.#fail(new CoreTransportError(error.message)));
    this.#child.stderr.on('data', (chunk) => {
      this.#stderr = (this.#stderr + String(chunk)).slice(-4000);
    });
    this.#child.on('error', (error) => this.#fail(new CoreTransportError(error.message)));
    this.#child.on('exit', (code) =>
      this.#fail(
        new CoreTransportError(
          `${this.#name} exited ${code}: ${this.#stderr
            .replace(/Bearer\s+\S+|[a-f0-9]{64}/gi, '[redacted]')
            .slice(-300)}`
        )
      )
    );
    this.#child.stdout.on('error', () =>
      this.#fail(new CoreTransportError(this.#name + ' output stream failed'))
    );
    createInterface({ input: this.#child.stdout })
      .on('line', (line) => this.#receive(line))
      .on('close', () =>
        this.#fail(
          new CoreTransportError(
            `${this.#name} output stream closed: ${this.#stderr.replace(/Bearer\s+\S+|\bsk-[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]{20,}|[a-f0-9]{64}/gi, '[redacted]').slice(-700)}`
          )
        )
      );
  }
  get alive(): boolean {
    return !this.#failure && !this.#closing;
  }
  get pid(): number | null {
    return this.alive ? (this.#child.pid ?? null) : null;
  }
  get sequence(): number {
    return this.#sequence;
  }
  observe(callback: (message: Rpc) => void): () => void {
    this.#observers.add(callback);
    return () => this.#observers.delete(callback);
  }
  observeClose(callback: () => void): () => void {
    if (!this.alive) {
      callback();
      return () => {};
    }
    this.#child.once('close', callback);
    return () => { this.#child.off('close', callback); };
  }
  /** The RPC response and following notifications may arrive in the same read chunk. */
  replayNotifications(afterSequence: number, callback: (message: Rpc) => void): void {
    for (const entry of this.#notifications.filter((entry) => entry.sequence > afterSequence))
      callback(entry.message);
  }
  handleRequests(callback: (message: Rpc) => unknown | undefined): () => void {
    this.#requestHandlers.add(callback);
    return () => this.#requestHandlers.delete(callback);
  }
  #send(message: Rpc): void {
    if (!this.alive) throw this.#failure ?? new Error(this.#name + ' is closing');
    this.#child.stdin.write(`${JSON.stringify(this.#jsonrpc ? { jsonrpc: '2.0', ...message } : message)}\n`);
  }
  notify(method: string, params?: unknown): void {
    this.#send({ method, ...(params === undefined ? {} : { params }) });
  }
  #receive(line: string): void {
    if (this.#failure) return;
    let message: Rpc;
    try {
      const value = JSON.parse(line);
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid RPC record');
      message = value as Rpc;
    } catch {
      this.#fail(new CoreTransportError(`Invalid ${this.#name} protocol record`));
      return;
    }
    if (message.id !== undefined && !message.method) {
      const pending = this.#pending.get(Number(message.id));
      if (!pending) return;
      this.#pending.delete(Number(message.id));
      pending.cleanup();
      if (message.error) pending.reject(new CoreRpcError(message.error));
      else pending.resolve(message.result);
      return;
    }
    if (message.method && message.id !== undefined) {
      try {
        for (const handler of this.#requestHandlers) {
          const result = handler(message);
          if (result === undefined) continue;
          this.#send({ id: message.id, result });
          return;
        }
        this.#send({
          id: message.id,
          error: { code: -32000, message: 'Workbench has not authorized this Runtime request' },
        });
      } catch {
        this.#fail(new CoreTransportError(this.#name + ' request routing failed'));
      }
      return;
    }
    const sequence = ++this.#sequence;
    this.#notifications.push({ message, sequence });
    if (this.#notifications.length > 512) this.#notifications.shift();
    try {
      for (const observer of this.#observers) observer(message);
    } catch {
      this.#fail(new CoreTransportError(this.#name + ' notification routing failed'));
      return;
    }
    for (const waiter of this.#waiters) {
      if (!waiter.matches(message, sequence)) continue;
      this.#waiters.delete(waiter);
      waiter.cleanup();
      waiter.resolve(message);
    }
  }
  #fail(error: Error): void {
    if (this.#failure) return;
    this.#failure = error;
    for (const pending of this.#pending.values()) {
      pending.cleanup();
      pending.reject(error);
    }
    this.#pending.clear();
    for (const waiter of this.#waiters) {
      waiter.cleanup();
      waiter.reject(error);
    }
    this.#waiters.clear();
    if (!this.#closing) void this.close().catch(() => {});
  }
  request(
    method: string,
    params: unknown,
    timeoutMs: number | null = 30_000,
    signal?: AbortSignal
  ): Promise<any> {
    if (!this.alive) return Promise.reject(this.#failure ?? new Error(this.#name + ' is closing'));
    if (signal?.aborted) return Promise.reject(new Error(this.#name + ' request cancelled'));
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const fail = (error: Error) => {
        this.#pending.delete(id);
        cleanup();
        reject(error);
      };
      const abort = () => fail(new Error(`${method} cancelled`));
      const timer =
        timeoutMs === null
          ? undefined
          : setTimeout(() => fail(new CoreTransportError(`${method} timed out`)), timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      this.#pending.set(id, { resolve, reject, cleanup });
      signal?.addEventListener('abort', abort, { once: true });
      try {
        this.#send({ id, method, params });
      } catch (error) {
        this.#pending.delete(id);
        cleanup();
        reject(error);
      }
    });
  }
  /** null waits for a terminal event without imposing a deadline on an active turn. */
  wait(
    method: string,
    predicate: (message: Rpc) => boolean,
    timeoutMs: number | null,
    afterSequence = this.#sequence,
    signal?: AbortSignal
  ): Promise<Rpc> {
    const matches = (message: Rpc, sequence: number) =>
      sequence > afterSequence && message.method === method && predicate(message);
    const existing = this.#notifications.find((entry) => matches(entry.message, entry.sequence));
    if (existing) return Promise.resolve(existing.message);
    if (!this.alive || signal?.aborted)
      return Promise.reject(this.#failure ?? new Error(this.#name + ' wait cancelled'));
    return new Promise((resolve, reject) => {
      const abort = () => {
        this.#waiters.delete(waiter);
        cleanup();
        reject(new Error(`${method} cancelled`));
      };
      const timer =
        timeoutMs === null
          ? undefined
          : setTimeout(() => {
              this.#waiters.delete(waiter);
              cleanup();
              reject(new Error(`${method} timed out`));
            }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      const waiter: Waiter = { matches, resolve, reject, cleanup };
      this.#waiters.add(waiter);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }
  async close(): Promise<void> {
    if (!this.#closing) {
      this.#closing = true;
      this.#fail(new CoreTransportError(this.#name + ' stopped'));
      this.#child.stdin.end();
    }
    const kill = () => {
      if (!this.#child.pid) return;
      try {
        terminateOwnedProcess(this.#child, 'SIGKILL');
      } catch {}
    };
    const timer = setTimeout(kill, 5000);
    try {
      await this.closed;
    } finally {
      clearTimeout(timer);
      kill();
    }
  }
}
