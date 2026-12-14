import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { codexAccountReference, prepareCodexHome } from './home.ts';
import { CoreRpcProcess } from '../../core-sdk/src/rpc-process.ts';

export type AppServerOptions = Readonly<{
  /** Persistent files stay outside a shared server's sandbox-visible cwd. */
  runtimeDirectory?: string;
  experimentalApi?: boolean;
  config?: readonly string[];
  env?: NodeJS.ProcessEnv;
}>;

/** Codex startup and handshake; the shared transport routes independent threads. */
export class AppServerSession extends CoreRpcProcess {
  #initialized?: Promise<void>;
  readonly #experimentalApi: boolean;
  constructor(cwd: string, command: string, options: AppServerOptions = {}) {
    const runtime = options.runtimeDirectory ?? cwd;
    const configuration = [
      `sqlite_home=${JSON.stringify(join(runtime, 'state'))}`,
      `log_dir=${JSON.stringify(join(runtime, 'logs'))}`,
      'features.plugins=false',
      'features.apps=false',
      'features.hooks=false',
      ...(options.config ?? []),
    ];
    super(command, ['app-server', '--stdio', ...configuration.flatMap((value) => ['-c', value])], cwd, {
      name: 'Codex App Server',
      env: {
        ...options.env,
        CODEX_HOME: options.env?.CODEX_HOME ?? prepareCodexHome(runtime),
        PYTHONDONTWRITEBYTECODE: '1',
      },
    });
    this.#experimentalApi = options.experimentalApi === true;
  }
  initialize(signal?: AbortSignal): Promise<void> {
    return (this.#initialized ??= this.request('initialize', {
      clientInfo: {
        name: 'zero-point-workbench',
        title: 'Zero Point Workbench',
        version: '0.1.0',
      },
      capabilities: { experimentalApi: this.#experimentalApi, requestAttestation: false },
    }, undefined, signal).then(() => {
      this.notify('initialized');
    }));
  }
}

type SharedServer = {
  command: string;
  reference: string;
  server: AppServerSession;
  owners: Set<object>;
  closing?: Promise<void>;
};
const servers = new Map<string, SharedServer>();

/** Borrow a matching running server for native maintenance, or close a one-shot process. */
export async function withAppServer<T>(
  command: string,
  runtimeDirectory: string | undefined,
  action: (server: AppServerSession) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  signal?.throwIfAborted();
  const existing = runtimeDirectory && servers.get(runtimeDirectory);
  if (existing && !existing.closing && existing.server.alive && existing.command === command &&
      existing.reference === codexAccountReference()) {
    await existing.server.initialize();
    return action(existing.server);
  }
  const directory = mkdtempSync(join(tmpdir(), 'workbench-codex-probe-'));
  let server: AppServerSession | undefined;
  try {
    server = new AppServerSession(join(directory, 'server'), command, {
      runtimeDirectory: runtimeDirectory ?? directory,
      experimentalApi: true,
    });
    await server.initialize(signal);
    return await action(server);
  } finally {
    await server?.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

function retireSharedServer(directory: string, entry: SharedServer): Promise<void> {
  return (entry.closing ??= entry.server.close().finally(() => {
    if (servers.get(directory) === entry) servers.delete(directory);
  }));
}

export async function sharedAppServer(
  command: string,
  directory: string,
  owner?: object,
  signal?: AbortSignal
): Promise<AppServerSession> {
  signal?.throwIfAborted();
  // Login may have created the selected source credential since this transport started.
  prepareCodexHome(directory);
  const reference = codexAccountReference();
  for (;;) {
    let entry = servers.get(directory);
    if (
      entry &&
      (entry.closing || entry.command !== command || entry.reference !== reference || !entry.server.alive)
    ) {
      await retireSharedServer(directory, entry);
      signal?.throwIfAborted();
      continue;
    }
    if (!entry) {
      // Native sandbox roots can include the process cwd. Keep it away from
      // employee workspaces, credentials, tool leases and persisted history.
      entry = {
        command,
        reference,
        owners: new Set(),
        server: new AppServerSession(join(directory, 'server'), command, {
          runtimeDirectory: directory,
          experimentalApi: true,
          config: ['thread_unload_delay_secs=0', 'features.realtime_conversation=true'],
        }),
      };
      servers.set(directory, entry);
    }
    if (owner) entry.owners.add(owner);
    await entry.server.initialize();
    return entry.server;
  }
}
export async function closeSharedAppServer(
  command: string,
  directory: string,
  owner?: object
): Promise<void> {
  const entry = servers.get(directory);
  if (entry?.command !== command) return;
  if (owner) {
    entry.owners.delete(owner);
    if (entry.owners.size) return;
  }
  await retireSharedServer(directory, entry);
}

/** An unsubscribe acknowledgement alone does not prove that execution stopped. */
export async function unloadThread(server: AppServerSession, threadId: string): Promise<void> {
  if (!server.alive || !threadId) return;
  try {
    const mark = server.sequence;
    const result = await server.request('thread/unsubscribe', { threadId });
    if (!['unsubscribed', 'notSubscribed', 'notLoaded'].includes(result.status))
      throw new Error('Invalid Codex thread unsubscribe result');
    if (result.status !== 'notLoaded')
      await server.wait('thread/closed', (message) => message.params?.threadId === threadId, 10_000, mark);
  } catch (error) {
    // A thread whose shutdown cannot be confirmed must not retain live tools.
    // Restarting this shared transport also interrupts its other active turns.
    await server.close();
    throw error;
  }
}
export function sharedAppServerPid(command: string, directory: string): number | null {
  const entry = servers.get(directory);
  return entry?.command === command ? entry.server.pid : null;
}
