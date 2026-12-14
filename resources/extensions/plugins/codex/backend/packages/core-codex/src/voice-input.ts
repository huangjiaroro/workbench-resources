import {
  AppServerSession,
  sharedAppServer,
  sharedAppServerPid,
  closeSharedAppServer,
  unloadThread,
} from './app-server.ts';
import { CoreRpcError } from '../../core-sdk/src/rpc-process.ts';
import { codexAccountReference } from './home.ts';
import { mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

import {spawnSync} from 'node:child_process';
import type {VoiceConnector,VoiceConnectionStage,VoiceProvider} from '../../core-sdk/src/voice-provider.ts';
export type {VoiceConnector,VoiceConnectionStage} from '../../core-sdk/src/voice-provider.ts';

type VoiceServer = {
  server: AppServerSession;
  key: string;
  reference: string;
  directory: string;
  idleThreads: string[];
  threads: Set<string>;
  command: string;
};

/** One local voice transport; cloud media sessions remain independently owned by clients. */
export class CodexVoiceRuntime {
  #entry?: VoiceServer;
  #closed = false;
  #preparing: Promise<VoiceServer | undefined> = Promise.resolve(undefined);
  readonly directory: string;
  constructor(directory: string) {
    this.directory = directory;
  }
  acquire(command: string, trace: (stage: VoiceConnectionStage) => void): Promise<VoiceServer> {
    const previous = this.#preparing.catch(() => undefined);
    const preparing = previous.then(async () => {
      if (this.#closed) throw new Error('语音服务已关闭');
      const reference = codexAccountReference();
      const key = createHash('sha256')
        .update(command + '\0' + reference)
        .digest('hex');
      if (this.#entry && (this.#entry.key !== key || !this.#entry.server.alive))
        await this.invalidate(this.#entry.server);
      if (this.#entry) {
        trace('process_reused');
        return this.#entry;
      }
      const directory = join(this.directory, 'voice');
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const previousPid = sharedAppServerPid(command, this.directory);
      const server = await sharedAppServer(command, this.directory, this);
      trace(previousPid === server.pid ? 'process_reused' : 'process_spawned');
      const entry: VoiceServer = {
        server,
        key,
        reference,
        directory,
        command,
        idleThreads: [],
        threads: new Set(),
      };
      this.#entry = entry;
      try {
        await server.initialize();
        trace('initialized');
        if (this.#closed || reference !== codexAccountReference())
          throw new Error('语音登录状态已改变，请重新连接');
        return entry;
      } catch (error) {
        await this.invalidate(server);
        throw error;
      }
    });
    this.#preparing = preparing;
    return preparing;
  }
  isCurrent(server: AppServerSession): boolean {
    return (
      !this.#closed &&
      this.#entry?.server === server &&
      server.alive &&
      this.#entry.reference === codexAccountReference()
    );
  }
  releaseThread(server: AppServerSession, threadId: string): void {
    if (this.isCurrent(server)) this.#entry!.idleThreads.push(threadId);
  }
  async retireChangedAccount(): Promise<void> {
    if (this.#entry && this.#entry.reference !== codexAccountReference())
      await this.invalidate(this.#entry.server);
  }
  async retireThread(server: AppServerSession, threadId: string): Promise<void> {
    if (!threadId) return;
    if (server.alive) {
      // Stop only this media controller. Failure to confirm unload is handled
      // by the shared transport's shutdown rule, including other active turns.
      if (!this.#entry?.idleThreads.includes(threadId))
        await server.request('thread/realtime/stop', { threadId }, 5_000).catch(() => {});
      await unloadThread(server, threadId);
    }
    if (this.#entry?.server === server) {
      this.#entry.threads.delete(threadId);
      this.#entry.idleThreads = this.#entry.idleThreads.filter((id) => id !== threadId);
    }
  }
  async invalidate(server: AppServerSession): Promise<void> {
    const entry = this.#entry;
    if (entry?.server !== server) return;
    this.#entry = undefined;
    try {
      await Promise.all([...entry.threads].map((id) => this.retireThread(server, id)));
    } finally {
      await closeSharedAppServer(entry.command, this.directory, this);
    }
  }
  async close(): Promise<void> {
    this.#closed = true;
    if (this.#entry) await this.invalidate(this.#entry.server);
    await this.#preparing.catch(() => {});
    if (this.#entry) await this.invalidate(this.#entry.server);
  }
}

/** App-server owns auth and SDP; the client takes over delegation before microphone transmission. */
export class CodexVoiceConnector implements VoiceConnector {
  #server?: AppServerSession;
  readonly #command: string;
  readonly #runtime: CodexVoiceRuntime;
  readonly #ownsRuntime: boolean;
  #threadId = '';
  #closed = false;
  #detached = false;
  #closing?: Promise<void>;
  readonly #trace: (stage: VoiceConnectionStage) => void;
  constructor(
    command: string,
    directory: string,
    trace: (stage: VoiceConnectionStage) => void = () => {},
    runtime?: CodexVoiceRuntime
  ) {
    this.#command = command;
    this.#runtime = runtime ?? new CodexVoiceRuntime(directory);
    this.#ownsRuntime = !runtime;
    this.#trace = trace;
  }
  isCurrent(): boolean {
    return !this.#server || this.#runtime.isCurrent(this.#server);
  }
  async connect(offer: string,instructions:string): Promise<string> {
    if (this.#closed) throw new Error('语音连接已取消');
    const lease = await this.#runtime.acquire(this.#command, this.#trace);
    const server = (this.#server = lease.server);
    if (this.#closed) {
      throw new Error('语音连接已取消');
    }
    let detachObserver = () => {};
    let errorText = '';
    let creatingThread = false;
    try {
      const account = await server.request('account/read', { refreshToken: false });
      this.#trace('account_read');
      if (account.account?.type !== 'chatgpt')
        throw new Error('请在 AI Engines 使用 codex login 登录 ChatGPT；语音不使用 API Key');
      if (this.#closed) throw new Error('语音连接已取消');
      const reusableThread = lease.idleThreads.pop();
      if (reusableThread) {
        this.#threadId = reusableThread;
        this.#trace('thread_reused');
      } else {
        creatingThread = true;
        const started = await server.request('thread/start', {
          cwd: lease.directory,
          ephemeral: true,
          approvalPolicy: 'untrusted',
          sandbox: 'read-only',
          dynamicTools: [],
          selectedCapabilityRoots: [],
          environments: [],
          config: {
            mcp_servers: {},
            features: {
              plugins: false,
              apps: false,
              hooks: false,
              memories: false,
              shell_tool: false,
              unified_exec: false,
              multi_agent: false,
              browser_use: false,
              computer_use: false,
            },
            realtime: { type: 'conversational', version: 'v3', transport: 'webrtc' },
            experimental_realtime_ws_backend_prompt: instructions,
          },
        });
        creatingThread = false;
        this.#threadId = started.thread.id;
        lease.threads.add(this.#threadId);
        this.#trace('thread_created');
      }
      if (this.#closed) throw new Error('语音连接已取消');
      const mark = server.sequence,
        failure = new AbortController();
      detachObserver = server.observe((message) => {
        // Observe arrival independently: SDP can precede the start RPC response.
        if (message.params?.threadId === this.#threadId && message.method === 'thread/realtime/sdp')
          this.#trace('sdp_received');
        if (message.params?.threadId === this.#threadId && message.method === 'thread/realtime/error') {
          errorText = 'ChatGPT 语音建连失败，请检查登录、网络与账号可用额度';
          failure.abort();
        }
      });
      this.#trace('realtime_requested');
      await server.request('thread/realtime/start', {
        threadId: this.#threadId,
        transport: { type: 'webrtc', sdp: offer },
        version: 'v3',
        outputModality: 'audio',
        includeStartupContext: false,
        clientManagedHandoffs: true,
        delegationAckFiller: false,
        flushTranscriptTailOnSessionEnd: false,
        realtimeStartInstructions: '',
        realtimeEndInstructions: '',
        prompt: instructions,
      });
      this.#trace('realtime_rpc_returned');
      const answer = await server.wait(
        'thread/realtime/sdp',
        (message) => message.params?.threadId === this.#threadId,
        30_000,
        mark,
        failure.signal
      );
      if (this.#closed) throw new Error('语音连接已取消');
      return String(answer.params.sdp);
    } catch (error) {
      if (creatingThread && !(error instanceof CoreRpcError)) await server.close();
      await this.#runtime.retireThread(server, this.#threadId);
      throw errorText ? new Error(errorText) : error;
    } finally {
      detachObserver();
    }
  }
  async detach(): Promise<void> {
    if (this.#closed || !this.#server) throw new Error('语音连接已取消');
    try {
      // The media peer must be connected first. Detaching before that can end negotiation;
      // leaving this controller attached after transmitting microphone audio can start native Agent turns.
      this.#trace('detach_requested');
      await this.#server.request('thread/realtime/stop', { threadId: this.#threadId }, 5_000);
      this.#trace('detach_rpc_returned');
      this.#detached = true;
    } catch (error) {
      await this.#runtime.retireThread(this.#server, this.#threadId);
      throw error;
    }
    // Stop has detached this native controller. Return its isolated thread for the next media session.
    await this.close();
  }
  close(): Promise<void> {
    this.#closed = true;
    return (this.#closing ??= (async () => {
      if (this.#server) {
        if (this.#detached && this.#server.alive) {
          this.#runtime.releaseThread(this.#server, this.#threadId);
          this.#trace('thread_released');
        } else if (!this.#detached) await this.#runtime.retireThread(this.#server, this.#threadId);
      }
      if (this.#ownsRuntime) await this.#runtime.close();
      if (this.#server && !this.#server.alive) this.#trace('process_closed');
    })());
  }
}

export const codexVoiceProvider:VoiceProvider={
  status(command,directory){
    const output=spawnSync(command,['--version'],{cwd:directory,encoding:'utf8',timeout:5000,maxBuffer:4096});
    const match=/codex-cli\s+(\d+)\.(\d+)\.(\d+)/.exec(output.stdout??'');
    const readable=output.status===0&&!!match,available=readable&&(Number(match[1])>0||Number(match[2])>=169);
    return {available,version:match?.[0]??null,error:available?null:readable?'WebRTC 语音接入需要 Codex 0.169.0 或更新版本，请在 AI Engines 检查客户端版本':'无法读取 Codex 客户端版本，请在 AI Engines 检查客户端路径与可用性'};
  },
  createRuntime:runtimeRoot=>new CodexVoiceRuntime(join(runtimeRoot,'codex-app-server')),
  createConnector:(command,directory,trace,runtime)=>new CodexVoiceConnector(command,directory,trace,runtime as CodexVoiceRuntime),
};
