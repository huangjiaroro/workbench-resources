import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
  watchFile,
  unwatchFile,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AntigravityServer } from './session.ts';
import { generalAgent, projectGeneralAgent } from './harness.ts';
import { contextWindow, reportedTokenUsage } from '../../core-sdk/src/token-usage.ts';
import { observeTaskPlan } from './plan.ts';
import { CoreRpcError, type Rpc } from '../../core-sdk/src/rpc-process.ts';
import {
  CoreTransportError,
  CorePreparationError,
  classifyCoreFailure,
  preparationError,
  isMissingNativeSession,
} from '../../core-sdk/src/failure.ts';
import { ToolLease } from '../../core-sdk/src/tool-lease.ts';
import { pluginCommandPath } from '../../core-sdk/src/command-environment.ts';
import { assertPinnedClient } from '../../core-sdk/src/client-revision.ts';
import { executionAccessMode } from '../../core-sdk/src/execution-access.ts';
import { policyHookCommand } from '../../core-sdk/src/platform/index.ts';
import { workbenchToolsFor } from '../../core-sdk/src/workbench-tools.ts';
import type { CoreAdapter, CoreRunInput, CoreRunResult, GeneralHarness } from '../../core-sdk/src/types.ts';

const tools = new Set(workbenchToolsFor('antigravity').map((tool) => tool.name));
const hostTool = (name: string) => tools.has(name) || /^mcp[_:.]+workbench[_:.]+/.test(name);
function writeJson(path: string, value: unknown): void {
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2), { flag: 'wx', mode: 0o600 });
  renameSync(temporary, path);
}

type Entry = {
  id: string;
  server: AntigravityServer;
  lease: ToolLease;
  environmentPath: string;
  config: string;
  defaultModel?: string;
  defaultEffort?: string;
  busy: boolean;
  closing?: Promise<void>;
  input?: CoreRunInput;
};
type SessionOptions = { projectRegistryDirectory?: string; artifactsDirectory?: string };
type PromptResult = { stopReason: string; usage?: unknown };
type PromptRequest = { digest: string; pending: boolean; result: Promise<PromptResult> };
type SteeringInput = { digest: string; confirmed: boolean; acknowledge: () => void };

export class AntigravityAdapter implements CoreAdapter {
  readonly workspacePolicy = {writableAdditionalRootsOnly:true,freshAfterFailedTurn:true,windowsCommandBridge:true};
  readonly id = 'antigravity' as const;
  readonly #command: string;
  readonly #directory: string;
  readonly #projectRegistryDirectory: string;
  readonly #artifactsDirectory: string;
  readonly #entries = new Map<string, Entry>();
  readonly #servers = new Map<string, AntigravityServer>();
  #setup: Promise<unknown> = Promise.resolve();
  #closed = false;
  constructor(
    command?: string,
    directory = join(tmpdir(), `workbench-agy-${randomUUID()}`),
    options: SessionOptions = {}
  ) {
    this.#command = command ?? process.env.AGY_CLI ?? 'agy';
    this.#directory = directory;
    this.#projectRegistryDirectory =
      options.projectRegistryDirectory ?? join(homedir(), '.gemini', 'config', 'projects');
    this.#artifactsDirectory = options.artifactsDirectory ?? join(homedir(), '.gemini', 'antigravity-cli', 'brain');
  }
  runtimeStatus(): Record<string, unknown> {
    const servers = [...this.#servers].flatMap(([profile, server]) => server.pid ? [{
      pid: server.pid,
      mode: profile === 'native' ? 'native' : 'general',
      templateDigest: profile === 'native' ? null : profile,
    }] : []);
    const sessions = [...this.#entries].map(([sessionDirectory, entry]) => ({
      sessionDirectory,
      nativeSessionId: entry.id,
      pid: entry.server.pid,
      busy: entry.busy && !entry.closing,
      retiring: Boolean(entry.closing),
      alive: entry.server.alive,
    }));
    return {
      coreId: this.id,
      processCount: servers.length,
      pid: servers[0]?.pid ?? null,
      servers,
      activeSessions: sessions.filter((entry) => entry.busy).length,
      idleSessions: sessions.filter((entry) => !entry.busy && !entry.retiring).length,
      sessions,
    };
  }
  #exclusive<T>(action: () => Promise<T>): Promise<T> {
    const result = this.#setup.then(action);
    this.#setup = result.catch(() => {});
    return result;
  }
  async #retire(key: string, entry: Entry): Promise<void> {
    if (entry.closing) return entry.closing;
    entry.lease.dispose();
    writeJson(entry.environmentPath, { active: false });
    entry.closing = entry.server.closeSession(entry.id).finally(() => {
      // Keep the closed marker available to the bridge until its worker stops.
      entry.lease.revoke();
      rmSync(entry.environmentPath, { force: true });
      rmSync(entry.environmentPath + '.stop', { force: true });
      if (this.#entries.get(key) === entry) this.#entries.delete(key);
    });
    return entry.closing;
  }
  #permission(server: AntigravityServer, message: Rpc): unknown {
    if (message.method !== 'session/request_permission') return undefined;
    const params = message.params;
    const entry = [...this.#entries.values()].find(
      (entry) => entry.server === server && entry.id === params?.sessionId && !entry.closing
    );
    const input = entry?.input;
    const name = String(params?.toolCall?.name ?? '');
    const allowed =
      entry?.busy &&
      input &&
      !input.signal?.aborted &&
      (input.accessMode === 'full-access' || (Boolean(input.toolServer) && hostTool(name)));
    const option =
      Array.isArray(params?.options) &&
      params.options.find((item: any) => item.kind === (allowed ? 'allow_once' : 'reject_once'));
    return {
      outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' },
    };
  }
  async #transport(workspace: string, harness?: GeneralHarness): Promise<AntigravityServer> {
    if (this.#closed) throw new Error('Antigravity adapter stopped');
    const key = harness?.digest ?? 'native';
    const directory = harness
      ? join(this.#directory, 'general', key, 'server')
      : join(this.#directory, 'server');
    const agent = harness && generalAgent(harness);
    if (agent) {
      projectGeneralAgent(workspace, agent);
      projectGeneralAgent(directory, agent);
    }
    let server = this.#servers.get(key);
    if (server && !server.alive) {
      await server.close();
      if (this.#closed) throw new Error('Antigravity adapter stopped');
      server = undefined;
    }
    if (!server) {
      const started = new AntigravityServer(this.#command, directory, agent?.name);
      this.#servers.set(key, started);
      server = started;
      started.handleRequests((message) => this.#permission(started, message));
      void started.closed.then(() => {
        if (this.#servers.get(key) === started) this.#servers.delete(key);
        return Promise.allSettled(
          [...this.#entries]
            .filter(([, entry]) => entry.server === started && !entry.busy)
            .map(([key, entry]) => this.#retire(key, entry))
        );
      });
    }
    try {
      await server.initialize();
      return server;
    } catch (error) {
      await server.close();
      throw error;
    }
  }
  #checkSavedPermissions(directory: string): void {
    // Existing private project bindings record explicit native permission
    // withdrawals. Keep enforcing them when moving their sessions onto ACP.
    const path = join(
      this.#directory,
      'project-bindings',
      `${createHash('sha256').update(directory).digest('hex')}.json`
    );
    if (!existsSync(path)) return;
    const binding = JSON.parse(readFileSync(path, 'utf8'));
    if (
      binding.sessionRoot !== directory ||
      typeof binding.projectId !== 'string' ||
      !/^[A-Za-z0-9_-]+$/.test(binding.projectId) ||
      !Array.isArray(binding.toolAllowRules) ||
      !binding.toolAllowRules.length ||
      binding.toolAllowRules.some((rule: unknown) => typeof rule !== 'string') ||
      typeof binding.toolContractRevision !== 'string'
    )
      throw new Error('Antigravity project binding is invalid');
    const config = JSON.parse(
      readFileSync(join(this.#projectRegistryDirectory, `${binding.projectId}.json`), 'utf8')
    );
    const uri = config.projectResources?.resources?.[0]?.folderUri;
    if (
      config.id !== binding.projectId ||
      typeof uri !== 'string' ||
      realpathSync(fileURLToPath(uri)) !== directory
    )
      throw new Error('Antigravity bound native project does not match its session');
    const grants = config.permissionGrants?.permissionGrants;
    if (
      binding.toolAllowRules.some((rule: string) => !grants?.allow?.includes(rule)) ||
      [...tools].some((name) => grants?.deny?.includes(`mcp(workbench/${name})`))
    )
      throw new Error('Antigravity Workbench tool permission was revoked');
  }
  async #acquire(input: CoreRunInput, turnId: string): Promise<Entry> {
    if (this.#closed || input.signal?.aborted) throw new Error('Antigravity run interrupted');
    const key = input.sessionDirectory;
    const roots = [
      ...new Set(
        [
          ...(input.skillDirectories ?? []),
          ...(input.toolDirectories ?? []),
          ...(input.projectDirectories ?? []),
          ...(input.writableDirectories ?? []),
        ].map((path) => realpathSync(path))
      ),
    ].sort();
    if (input.toolServer) this.#checkSavedPermissions(key);
    const config = JSON.stringify([
      Boolean(input.toolServer),
      input.accessMode,
      input.evidenceOnly ?? false,
      input.allowedWorkbenchTools,
      roots,
      input.commandDirectories ?? [],
      input.pathEnvironment ?? {},
      input.harness?.digest ?? null,
    ]);
    let entry = this.#entries.get(key);
    const defaults = entry && { model: entry.defaultModel, effort: entry.defaultEffort };
    if (entry?.busy) throw new Error('Employee session is busy');
    if (
      entry &&
      (entry.closing ||
        !entry.server.alive ||
        entry.id !== input.nativeSessionId ||
        entry.config !== config ||
        input.refreshSkills)
    ) {
      await this.#retire(key, entry);
      entry = undefined;
    }
    const server = await this.#transport(key, input.harness);
    if (!entry) {
      const lease = new ToolLease(join(this.#directory, 'tool-bindings'));
      const environmentPath = lease.path + '.environment';
      const agents = join(key, '.agents');
      mkdirSync(agents, { recursive: true, mode: 0o700 });
      const hooksPath = join(agents, 'hooks.json');
      const hooks = existsSync(hooksPath) ? JSON.parse(readFileSync(hooksPath, 'utf8')) : {};
      if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks))
        throw new Error('Invalid Antigravity session hooks');
      hooks['workbench-command-environment'] = {
        PreToolUse: [
          {
            matcher: input.evidenceOnly ? '.*' : 'run_command',
            hooks: [
              {
                type: 'command',
                command: policyHookCommand([
                  process.execPath,
                  fileURLToPath(new URL('./command-environment.mjs', import.meta.url)),
                  environmentPath,
                ]),
                timeout: 10,
              },
            ],
          },
        ],
      };
      hooks['workbench-turn-lifecycle'] = {
        Stop: [
          {
            type: 'command',
            command: policyHookCommand([
              process.execPath,
              fileURLToPath(new URL('./turn-lifecycle.mjs', import.meta.url)),
              environmentPath,
            ]),
            timeout: 10,
          },
        ],
      };
      writeJson(hooksPath, hooks);
      const mcpServers = input.toolServer
        ? [
            {
              name: 'workbench',
              command: process.execPath,
              args: [
                fileURLToPath(new URL('../../core-sdk/src/mcp-server.mjs', import.meta.url)),
                'antigravity',
              ],
              env: [{ name: 'WORKBENCH_TOOL_BINDING', value: lease.path }, ...(input.allowedWorkbenchTools
                ? [{ name: 'WORKBENCH_TOOL_ALLOWLIST', value: input.allowedWorkbenchTools.join(',') }] : [])],
            },
          ]
        : [];
      entry = {
        id: input.nativeSessionId ?? '',
        server,
        lease,
        environmentPath,
        config,
        busy: true,
      };
      this.#entries.set(key, entry);
      try {
        input.onEvent?.({ type: 'progress', phase: 'initializing' });
        const started = await server.request(
          input.nativeSessionId ? 'session/resume' : 'session/new',
          {
            ...(input.nativeSessionId ? { sessionId: input.nativeSessionId } : {}),
            cwd: key,
            additionalDirectories: roots,
            mcpServers,
          },
          30_000
        );
        if (typeof started.sessionId === 'string') entry.id = started.sessionId;
        entry.defaultModel =
          defaults?.model ??
          started.configOptions?.find((option: any) => option.id === 'model')?.currentValue;
        entry.defaultEffort =
          defaults?.effort ??
          started.configOptions?.find((option: any) => option.id === 'thought_level')?.currentValue;
        if (!entry.id || (input.nativeSessionId && entry.id !== input.nativeSessionId))
          throw new Error('Antigravity returned a different native session');
        if (this.#closed || input.signal?.aborted) throw new Error('Antigravity run interrupted');
      } catch (error) {
        // An explicit RPC rejection did not create a session. Only an
        // uncertain creation or transport failure requires a shared shutdown.
        if ((!entry.id && !(error instanceof CoreRpcError)) || error instanceof CoreTransportError)
          await server.close();
        await this.#retire(key, entry);
        throw error;
      }
    }
    entry.busy = true;
    entry.input = input;
    try {
      const model = input.model ?? entry.defaultModel,
        effort = input.reasoningEffort ?? (!input.model ? entry.defaultEffort : undefined);
      if (!model) throw new Error('Antigravity 未报告 CLI 默认模型');
      await server.request('session/set_config_option', {
        sessionId: entry.id,
        configId: 'model',
        value: model,
      });
      if (effort)
        await server.request('session/set_config_option', {
          sessionId: entry.id,
          configId: 'thought_level',
          value: effort,
        });
      await server.request('session/set_mode', { sessionId: entry.id, modeId: 'accept-edits' });
      if (input.toolServer) entry.lease.activate(input.toolServer);
      writeJson(entry.environmentPath, {
        active: true,
        sessionId: entry.id,
        turnId,
        directory: key,
        accessMode: input.accessMode,
        evidenceOnly: input.evidenceOnly,
        workbenchTools: input.allowedWorkbenchTools ?? [],
        environment: {
          ...input.pathEnvironment,
          ...(input.commandDirectories?.length ? { PATH: pluginCommandPath(input.commandDirectories) } : {}),
        },
      });
      return entry;
    } catch (error) {
      await this.#retire(key, entry);
      throw error;
    }
  }
  async run(input: CoreRunInput): Promise<CoreRunResult> {
    assertPinnedClient(this.#command, input.clientRevision);
    input = {
      ...input,
      sessionDirectory: realpathSync(input.sessionDirectory),
      accessMode: executionAccessMode(input.accessMode ?? 'restricted'),
    };
    const key = input.sessionDirectory;
    const nativeTurnId = randomUUID();
    const entry = await this.#exclusive(() => this.#acquire(input, nativeTurnId)).catch(async (error) => {
      const cached = this.#entries.get(key);
      if (cached && !cached.busy) await this.#retire(key, cached);
      const prepared = preparationError(error);
      throw new CorePreparationError(prepared.message, prepared.failure.kind, false);
    });
    let accepted = false,
      sent = false,
      terminal = false,
      completed = false,
      segment = 0;
    let current = '',
      currentText = '',
      thinking = '';
    const messages: string[] = [];
    const fullText = () => (current ? [...messages, currentText] : messages).join('\n');
    const calls = new Map<string, any>();
    let latestPrompt: PromptRequest;
    let settlingPrompt: PromptRequest | undefined;
    let delivery: Promise<void> | undefined;
    let steering: SteeringInput | undefined;
    const plan = observeTaskPlan(this.#artifactsDirectory, entry.id,
      plan => {if (sent && !terminal && !input.signal?.aborted) input.onEvent?.({type: 'plan', plan});},
      () => {if (sent && !terminal && !input.signal?.aborted) input.onEvent?.({type: 'warning', message: 'Antigravity 原生任务清单读取失败，已保留最后一次计划。', willRetry: false});});
    // A previous turn's unchanged artifact is not a plan for this new input.
    plan.read();
    let resolveIdle!: () => void;
    let rejectIdle!: (error: unknown) => void;
    const idle = new Promise<void>((resolve, reject) => {
      resolveIdle = resolve;
      rejectIdle = reject;
    });
    let fullyIdle: boolean | undefined;
    // The native hook and ACP stream arrive independently. Read only this run's
    // observation, and keep the tool stream attached throughout background work.
    const stopPath = entry.environmentPath + '.stop';
    const readStop = () => {
      if (!existsSync(stopPath)) return;
      const observation = JSON.parse(readFileSync(stopPath, 'utf8'));
      if (
        observation.sessionId === entry.id &&
        observation.turnId === nativeTurnId &&
        typeof observation.fullyIdle === 'boolean'
      ) {
        if (steering && observation.inputDigest === steering.digest) {
          steering.confirmed = true;
          steering.acknowledge();
        }
        // A superseded prompt can return before the latest prompt's Stop hook.
        if (settlingPrompt && (settlingPrompt === initialPrompt || observation.inputDigest === settlingPrompt.digest)) {
          fullyIdle = observation.fullyIdle;
          if (fullyIdle) resolveIdle();
        }
      }
    };
    const observeStop = () => {
      try {
        readStop();
      } catch (error) {
        rejectIdle(error);
      }
    };
    watchFile(stopPath, { interval: 100, persistent: false }, observeStop);
    const detachClose = entry.server.observeClose(() => {
      observeStop();
      rejectIdle(new CoreTransportError('Antigravity stopped before execution became idle'));
    });
    // Attach rejection handling before sending a prompt, even if it fails first.
    void idle.catch(() => {});
    let resolveInterrupted!: () => void;
    const interrupted = new Promise<void>(resolve => {
      resolveInterrupted = resolve;
    });
    const confirm = () => {
      if (!accepted) {
        accepted = true;
        input.onInputAccepted?.(entry.id);
      }
    };
    const finishMessage = (phase: 'commentary' | 'final_answer') => {
      if (!current) return;
      input.onEvent?.({ type: 'message', itemId: current, text: currentText, phase, status: 'completed' });
      messages.push(currentText);
      current = '';
      currentText = '';
    };
    const requestPrompt = (text: string): PromptRequest => {
      const request: PromptRequest = {
        digest: createHash('sha256').update(text).digest('hex'),
        pending: true,
        result: entry.server.request('session/prompt', {
          sessionId: entry.id,
          prompt: [{ type: 'text', text }],
        }, null),
      };
      request.result = request.result.finally(() => { request.pending = false; });
      return request;
    };
    let initialPrompt: PromptRequest;
    const detach = entry.server.observe((message) => {
      if (message.method !== 'session/update' || message.params?.sessionId !== entry.id || !sent || terminal)
        return;
      const update = message.params.update;
      if (!update || typeof update.sessionUpdate !== 'string') return;
      if (update.sessionUpdate === 'usage_update') {
        const context = contextWindow(update.used, update.size);
        if (context) input.onEvent?.({ type: 'usage', usage: { context } });
        return;
      }
      if (
        [
          'user_message_chunk',
          'agent_message_chunk',
          'agent_thought_chunk',
          'tool_call',
          'tool_call_update',
        ].includes(update.sessionUpdate)
      )
        confirm();
      if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
        current ||= `${nativeTurnId}:message:${segment++}`;
        currentText += update.content.text;
        input.onEvent?.({ type: 'progress', phase: 'generating' });
        input.onEvent?.({
          type: 'message',
          itemId: current,
          text: currentText,
          phase: null,
          status: 'streaming',
        });
      }
      if (update.sessionUpdate === 'agent_thought_chunk' && update.content?.type === 'text') {
        thinking = (thinking + update.content.text).slice(0, 100_000);
        input.onEvent?.({
          type: 'message',
          itemId: `${nativeTurnId}:thinking`,
          text: thinking,
          phase: 'thinking',
          status: 'streaming',
        });
      }
      if (
        ['tool_call', 'tool_call_update'].includes(update.sessionUpdate) &&
        typeof update.toolCallId === 'string'
      ) {
        // Existing tool updates patch that tool; they do not start a new
        // message segment or clear a reply which arrived before the update.
        if (update.sessionUpdate === 'tool_call' && !calls.has(update.toolCallId))
          finishMessage('commentary');
        const previous = calls.get(update.toolCallId) ?? {};
        const call = { ...previous, ...update };
        calls.set(update.toolCallId, call);
        const name = String(call.name ?? call.title ?? 'tool');
        if (input.toolServer && hostTool(name)) return;
        const status =
          call.status === 'completed'
            ? 'succeeded'
            : ['failed', 'cancelled'].includes(call.status)
              ? 'failed'
              : 'running';
        const event = {
          type: 'tool' as const,
          itemId: update.toolCallId,
          name,
          status: status as 'running' | 'succeeded' | 'failed',
          ...(call.rawInput === undefined ? {} : { args: call.rawInput }),
          ...(call.rawOutput === undefined ? {} : { result: call.rawOutput }),
        };
        const signature = JSON.stringify(event);
        if (previous.signature !== signature) {
          calls.set(update.toolCallId, { ...call, signature });
          input.onEvent?.(event);
          if (status !== 'running') plan.read();
        }
      }
    });
    let cancelTimer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      resolveInterrupted();
      entry.lease.revoke();
      writeJson(entry.environmentPath, { active: false });
      try {
        entry.server.notify('session/cancel', { sessionId: entry.id });
      } catch {}
      cancelTimer ??= setTimeout(() => {
        void entry.server.close();
      }, 10_000);
    };
    input.signal?.addEventListener('abort', cancel, { once: true });
    try {
      input.onEvent?.({ type: 'session', nativeSessionId: entry.id, nativeTurnId });
      input.onEvent?.({ type: 'progress', phase: 'waiting_response' });
      if (input.signal?.aborted)
        return { nativeSessionId: entry.id, nativeTurnId, status: 'interrupted', text: '' };
      sent = true;
      plan.read();
      const instructions = input.toolServer && !input.evidenceOnly
        ? `Read AGENTS.md for the current session instructions.\n\n${input.prompt}`
        : input.prompt;
      const prompt = input.evidenceOnly ? instructions : `For multi-step work, maintain your native task checklist at ${plan.path} using [ ] (pending), [/] (in progress), and [x] (completed). Update it as work progresses. Skip the checklist for a simple single action.\n\n${instructions}`;
      initialPrompt = latestPrompt = requestPrompt(prompt);
      input.onMessageReceiver?.((text) => {
        const previous = latestPrompt;
        if (!previous.pending || steering || input.signal?.aborted || terminal)
          return Promise.reject(new Error('Antigravity 当前请求已结束，补充消息待续接。'));
        const next = requestPrompt(text);
        let acknowledge!: () => void;
        let reject!: (error: unknown) => void;
        const receipt = new Promise<void>((resolve, rejectReceipt) => {
          acknowledge = resolve;
          reject = rejectReceipt;
        });
        const message: SteeringInput = { digest: next.digest, confirmed: false, acknowledge };
        steering = message;
        latestPrompt = next;
        next.result = next.result.then((result) => {
          if (result.stopReason === 'cancelled' && !message.confirmed) {
            reject(new Error('Antigravity 已取消补充消息。'));
            return result;
          }
          message.confirmed = true;
          acknowledge();
          return result;
        }).catch((error) => {
          reject(error);
          // ACP can reject an invalid request before it reaches the model. Any
          // other unconfirmed failure may have already acted on the message.
          const code = error instanceof CoreRpcError ? (error.details as { code?: number })?.code : undefined;
          if (!message.confirmed && (code === -32601 || code === -32602 || code === -32002)) {
            latestPrompt = previous;
            return previous.result;
          }
          if (!message.confirmed)
            throw new CoreTransportError(`Antigravity 补充消息的送达结果待核实：${String(error)}`);
          throw error;
        });
        void next.result.catch(() => {});
        // Until the previous RPC has handed off, keep later messages in the
        // Workbench inbox so at most two requests overlap on this session.
        delivery = receipt.then(async () => { await previous.result.catch(() => {}); }).finally(() => {
          steering = undefined;
        });
        return delivery;
      });
      let result: PromptResult;
      for (;;) {
        const request: PromptRequest = latestPrompt;
        try {
          result = await request.result;
        } catch (error) {
          if (request !== latestPrompt) continue;
          throw error;
        }
        if (request === latestPrompt) {
          settlingPrompt = request;
          break;
        }
      }
      const tokens = reportedTokenUsage(result.usage);
      if (tokens) input.onEvent?.({ type: 'usage', usage: { tokens } });
      if (result.stopReason === 'end_turn') {
        readStop();
        // Stop hooks run before the initial prompt response. A missing receipt
        // cannot confirm completion or justify leaving authority live forever.
        if (fullyIdle === undefined)
          throw new CoreTransportError('Antigravity 未返回本轮 Stop 状态，执行结果待核实。');
        const stillRunning = [...calls.values()].some(
          call => !hostTool(String(call.name ?? call.title ?? 'tool')) &&
            !['completed', 'failed', 'cancelled'].includes(call.status)
        );
        if (stillRunning || !fullyIdle) finishMessage('commentary');
        await Promise.race([idle, interrupted]);
      }
      await delivery?.catch(() => {});
      plan.read();
      terminal = true;
      confirm();
      const finished = result.stopReason === 'end_turn' && !input.signal?.aborted;
      const response = finished ? currentText : fullText();
      finishMessage(finished ? 'final_answer' : 'commentary');
      if (thinking)
        input.onEvent?.({
          type: 'message',
          itemId: `${nativeTurnId}:thinking`,
          text: thinking,
          phase: 'thinking',
          status: 'completed',
        });
      const status =
        result.stopReason === 'cancelled' || input.signal?.aborted
          ? 'interrupted'
          : result.stopReason === 'end_turn' && response.trim()
            ? 'completed'
            : 'failed';
      completed = status === 'completed';
      return {
        nativeSessionId: entry.id,
        nativeTurnId,
        status,
        text: response,
        ...(status === 'failed'
          ? {
              errorText: result.stopReason === 'end_turn'
                ? 'Antigravity 未返回正文，本轮未完成。'
                : `Antigravity turn ended: ${result.stopReason}`,
              failure: { kind: 'execution' as const, resumeSession: false },
            }
          : {}),
      };
    } catch (error) {
      finishMessage('commentary');
      const unknown = sent && error instanceof CoreTransportError;
      return {
        nativeSessionId: entry.id,
        nativeTurnId,
        status: unknown ? 'outcome_unknown' : 'failed',
        text: fullText(),
        errorText: error instanceof Error ? error.message : String(error),
        ...(!unknown
          ? {
              failure:
                input.nativeSessionId &&
                isMissingNativeSession(error instanceof CoreRpcError ? error.details : error)
                  ? { kind: 'session_unavailable' as const, resumeSession: false }
                  : (classifyCoreFailure(error instanceof CoreRpcError ? error.details : error, false) ?? {
                      kind: 'execution' as const,
                      resumeSession: false,
                    }),
            }
          : {}),
      };
    } finally {
      plan.read();
      plan.close();
      terminal = true;
      detach();
      detachClose();
      unwatchFile(stopPath, observeStop);
      rmSync(stopPath, { force: true });
      clearTimeout(cancelTimer);
      input.signal?.removeEventListener('abort', cancel);
      entry.input = undefined;
      entry.lease.revoke();
      writeJson(entry.environmentPath, { active: false });
      input.onTurnEnd?.();
      entry.busy = false;
      if (!completed || !entry.server.alive || input.signal?.aborted)
        await this.#retire(key, entry).catch(() => {});
    }
  }
  async forgetSessions({ sessionRoots }: { sessionRoots: readonly string[] }): Promise<void> {
    await this.#exclusive(async () => {
      const roots = sessionRoots.map((root) => (existsSync(root) ? realpathSync(root) : root));
      const owned = [...this.#entries].filter(([key]) =>
        roots.some((root) => key === root || key.startsWith(root + sep))
      );
      if (owned.some(([, entry]) => entry.busy)) throw new Error('Antigravity session is still running');
      await Promise.all(owned.map(([key, entry]) => this.#retire(key, entry)));
    });
  }
  async close(): Promise<void> {
    this.#closed = true;
    for (const entry of this.#entries.values()) {
      entry.lease.dispose();
      writeJson(entry.environmentPath, { active: false });
    }
    await Promise.all([...this.#servers.values()].map((server) => server.close()));
    await this.#setup.catch(() => {});
    await Promise.all([...this.#entries].map(([key, entry]) => this.#retire(key, entry)));
  }
}
