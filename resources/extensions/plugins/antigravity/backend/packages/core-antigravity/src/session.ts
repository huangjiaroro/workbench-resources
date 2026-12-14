import { CoreRpcProcess } from '../../core-sdk/src/rpc-process.ts';

/** One ACP front process; Antigravity owns the isolated session workers. */
export class AntigravityServer extends CoreRpcProcess {
  #initializing?: Promise<void>;
  constructor(command: string, directory: string, agent?: string) {
    super(
      command,
      [
        'acp',
        '--process-per-session',
        '--sandbox',
        '--disable-telemetry',
        '--log-file',
        `${directory}/acp.log`,
        ...(agent ? ['--agent', agent] : []),
      ],
      directory,
      {
        name: 'Antigravity ACP',
        jsonrpc: true,
        env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true', PYTHONDONTWRITEBYTECODE: '1' },
      }
    );
  }
  initialize(): Promise<void> {
    return (this.#initializing ??= this.request('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'zero-point-workbench', version: '0.1.0' },
      clientCapabilities: {},
    }).then((result) => {
      if (
        result.protocolVersion !== 1 ||
        !result.agentCapabilities?.sessionCapabilities?.resume ||
        !result.agentCapabilities?.sessionCapabilities?.close
      )
        throw new Error('Antigravity ACP must support protocol v1, session resume and close');
    }));
  }
  async closeSession(sessionId: string): Promise<void> {
    if (!this.alive) {
      await this.close();
      return;
    }
    if (!sessionId) return;
    try {
      await this.request('session/close', { sessionId }, 10_000);
    } catch (error) {
      await this.close();
      throw error;
    }
  }
}
