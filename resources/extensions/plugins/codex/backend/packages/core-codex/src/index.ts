import { CoreRpcError } from '../../core-sdk/src/rpc-process.ts';
import { executionPlan } from '../../workbench-protocol/src/execution-plan.ts';
import {
  classifyCoreFailure,
  CoreTransportError,
  isMissingNativeSession,
} from '../../core-sdk/src/failure.ts';
import { pluginCommandPath } from '../../core-sdk/src/command-environment.ts';
import { randomUUID } from 'node:crypto';
import { createReadStream, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { workbenchToolsFor } from '../../core-sdk/src/workbench-tools.ts';
import { ToolLease } from '../../core-sdk/src/tool-lease.ts';
import { assertPinnedClient } from '../../core-sdk/src/client-revision.ts';
import { contextWindow, reportedTokenUsage } from '../../core-sdk/src/token-usage.ts';
import type { TokenUsage } from '../../workbench-protocol/src/token-usage.ts';
import type { CoreAdapter, CoreRunInput, CoreRunResult, CoreModel } from '../../core-sdk/src/types.ts';
import { codexExecutionAccess, executionAccessMode } from '../../core-sdk/src/execution-access.ts';
import { instructionDigest } from '../../core-sdk/src/harness.ts';
import {
  AppServerSession,
  sharedAppServer,
  closeSharedAppServer,
  sharedAppServerPid,
  withAppServer,
  unloadThread,
} from './app-server.ts';

const collabAgentTools = new Set([
  'spawnAgent', 'sendInput', 'resumeAgent', 'wait', 'closeAgent',
  'sendMessage', 'followupTask', 'interruptAgent', 'listAgents',
]);

/** Discovery shares the execution transport but never starts a turn. */
export async function discoverCodexModels(
  command: string,
  directory: string,
  signal?: AbortSignal
): Promise<CoreModel[]> {
  return readModelCatalog(await sharedAppServer(command, directory), signal);
}

/** A settings refresh can read models without leaving an execution server running. */
export function probeCodexModels(command: string, signal?: AbortSignal): Promise<CoreModel[]> {
  return withAppServer(command, undefined, (server) => readModelCatalog(server, signal), signal);
}

async function readModelCatalog(server: AppServerSession, signal?: AbortSignal): Promise<CoreModel[]> {
  const models: CoreModel[] = [],
    cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await server.request(
      'model/list',
      { limit: 100, includeHidden: false, ...(cursor ? { cursor } : {}) },
      30_000,
      signal
    );
    if (!Array.isArray(page.data)) throw new Error('Invalid Codex model catalog');
    for (const entry of page.data) {
      if (entry.hidden || typeof entry.model !== 'string') continue;
      models.push({
        id: entry.model,
        displayName: entry.displayName ?? entry.model,
        isDefault: entry.isDefault === true,
        defaultReasoningEffort: entry.defaultReasoningEffort ?? null,
        supportedReasoningEfforts: (entry.supportedReasoningEfforts ?? []).map((effort: any) => ({
          reasoningEffort: String(effort.reasoningEffort),
          description: String(effort.description ?? ''),
        })),
        effortSource: 'protocol',
      });
    }
    cursor = page.nextCursor || undefined;
    if (cursor && cursors.has(cursor)) throw new Error('Codex model catalog repeated a cursor');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  if (!models.length) throw new Error('Codex returned an empty model catalog');
  return models;
}

type Thread = {
  id: string;
  server: AppServerSession;
  lease: ToolLease;
  busy: boolean;
  tools: 'codex' | 'shared' | undefined;
  accessMode: string;
  commands: string;
  model: string;
  harnessDigest?: string;
  usage?: TokenUsage;
  closing?: Promise<void>;
};

function usageSince(total: TokenUsage, previous: TokenUsage | undefined): TokenUsage | undefined {
  if (!previous || total.total < previous.total) return;
  const difference = (current?: number, baseline?: number) =>
    current !== undefined && baseline !== undefined && current >= baseline ? current - baseline : undefined;
  return {
    total: total.total - previous.total,
    input: difference(total.input, previous.input),
    output: difference(total.output, previous.output),
    cacheRead: difference(total.cacheRead, previous.cacheRead),
    cacheWrite: difference(total.cacheWrite, previous.cacheWrite),
  };
}

export class CodexAdapter implements CoreAdapter {
  readonly id = 'codex' as const;
  readonly #command: string;
  readonly #directory: string;
  readonly #threads = new Map<string, Thread>();
  readonly #quarantined = new Set<string>();
  readonly #busySessions = new Set<string>();
  readonly #pauseHistory = new AbortController();
  #observedServer?: AppServerSession;
  #closed = false;
  runtimeStatus(): Record<string, unknown> {
    const pid = sharedAppServerPid(this.#command, this.#directory);
    const sessions = [...this.#threads].map(([sessionDirectory, thread]) => ({
      sessionDirectory,
      nativeSessionId: thread.id,
      pid: thread.server.pid,
      busy: thread.busy,
    }));
    return {
      coreId: this.id,
      processCount: pid ? 1 : 0,
      pid,
      sessions,
      activeSessions: this.#busySessions.size,
      cachedThreads: sessions.length,
      quarantinedThreads: this.#quarantined.size,
    };
  }
  constructor(
    command = process.env.CODEX_CLI ?? 'codex',
    directory = join(tmpdir(), `workbench-codex-${randomUUID()}`)
  ) {
    this.#command = command;
    this.#directory = directory;
  }
  async #release(key: string, thread: Thread): Promise<void> {
    if (thread.closing) return thread.closing;
    thread.lease.dispose();
    const unloaded = thread.server.alive ? unloadThread(thread.server, thread.id) : thread.server.closed;
    thread.closing = unloaded.finally(() => {
      thread.lease.revoke();
      if (this.#threads.get(key) === thread) this.#threads.delete(key);
    });
    return thread.closing;
  }
  async run(input: CoreRunInput): Promise<CoreRunResult> {
    assertPinnedClient(this.#command, input.clientRevision);
    if (this.#closed) throw new Error('Codex adapter stopped');
    const harness = input.harness;
    if (harness && (
      harness.mode !== 'general' || typeof harness.baseInstructions !== 'string' ||
      !harness.baseInstructions.trim() || instructionDigest(harness.baseInstructions) !== harness.digest
    )) throw new Error('Codex 通用指令与任务快照摘要不一致');
    const accessMode = executionAccessMode(input.accessMode ?? 'restricted');
    const readOnly = input.evidenceOnly === true;
    const toolScope = input.toolServer ? (input.toolServer.pathRoots ? 'codex' : 'shared') : undefined;
    const commandEnvironment = JSON.stringify([input.commandDirectories ?? [], input.pathEnvironment ?? {}, input.allowedWorkbenchTools]);
    const key = input.sessionDirectory;
    if (this.#busySessions.has(key)) throw new Error('Employee session is busy');
    this.#busySessions.add(key);
    let thread: Thread | undefined,
      turnId = '',
      turnFinished = false,
      turnSent = false;
    let streamedText = '';
    let detach = () => {},
      detachRequests = () => {};
    let abortListener = () => {};
    let authorityEnded = false;
    const endAuthority = () => {
      if (!authorityEnded) {
        authorityEnded = true;
        input.onTurnEnd?.();
      }
    };
    try {
      const cached = this.#threads.get(key);
      await cached?.closing;
      mkdirSync(key, { recursive: true, mode: 0o700 });
      const server = await sharedAppServer(this.#command, this.#directory, this);
      if (this.#observedServer !== server) {
        this.#observedServer = server;
        void server.closed.then(() =>
          Promise.allSettled(
            [...this.#threads]
              .filter(([, thread]) => thread.server === server && !thread.busy)
              .map(([key, thread]) => this.#release(key, thread))
          )
        );
      }
      input.onEvent?.({
        type: 'progress',
        phase: cached?.server.alive && cached.id === input.nativeSessionId ? 'preparing' : 'initializing',
      });
      if (input.signal?.aborted || this.#closed) throw new Error('Codex run cancelled');
      // Resolve before thread/start as well as turn/start: initializing with an
      // unrelated CLI default can leave model-specific built-in tools stale.
      let model = input.model,
        effort = input.reasoningEffort;
      if (!model || (!effort && input.nativeSessionId)) {
        const discovery = await sharedAppServer(this.#command, this.#directory);
        if (!model) {
          const { config } = await discovery.request('config/read', { includeLayers: false, cwd: key });
          model = config?.model;
          effort ??= config?.model_reasoning_effort;
        }
        if (!model || (!effort && input.nativeSessionId)) {
          const models = await discoverCodexModels(this.#command, this.#directory, input.signal);
          model ??= models.find((item) => item.isDefault)?.id;
          effort ??= models.find((item) => item.id === model)?.defaultReasoningEffort;
        }
        if (!model) throw new Error('Codex 未报告 CLI 默认模型，无法恢复默认选择');
        if (!effort && input.nativeSessionId)
          throw new Error('Codex 未报告所选模型的默认思考强度，无法恢复默认选择');
      }
      if (input.signal?.aborted || this.#closed) throw new Error('Codex run cancelled');
      thread = this.#threads.get(key);
      if (
        thread &&
        (thread.id !== input.nativeSessionId ||
          thread.server !== server ||
          !thread.server.alive ||
          thread.model !== model ||
          thread.harnessDigest !== harness?.digest ||
          thread.tools !== toolScope ||
          thread.accessMode !== (readOnly ? 'evidence-only' : accessMode) ||
          thread.commands !== commandEnvironment)
      ) {
        await this.#release(key, thread);
        thread = undefined;
      }
      if (input.nativeSessionId && this.#quarantined.has(input.nativeSessionId)) {
        return {
          nativeSessionId: input.nativeSessionId,
          nativeTurnId: '',
          status: 'outcome_unknown',
          text: '',
          errorText: 'Codex 原回合的结束状态尚未确认；请先核实原执行，未自动重发或新建会话。',
        };
      }
      if (input.signal?.aborted || this.#closed) throw new Error('Codex run cancelled');
      let resumeMark: number | undefined;
      if (!thread) {
        const lease = new ToolLease(join(this.#directory, 'tool-bindings'));
        const config = input.toolServer
          ? {
              mcp_servers: {
                workbench: {
                  command: process.execPath,
                  args: [
                    fileURLToPath(new URL('../../core-sdk/src/mcp-server.mjs', import.meta.url)),
                    ...(toolScope === 'codex' ? ['codex'] : []),
                  ],
                  env: { WORKBENCH_TOOL_BINDING: lease.path, ...(input.allowedWorkbenchTools ? { WORKBENCH_TOOL_ALLOWLIST: input.allowedWorkbenchTools.join(',') } : {}) },
                  required: true,
                },
              },
            }
          : undefined;
        thread = {
          id: input.nativeSessionId ?? '',
          server,
          lease,
          busy: true,
          tools: toolScope,
          accessMode: readOnly ? 'evidence-only' : accessMode,
          commands: commandEnvironment,
          model,
          harnessDigest: harness?.digest,
          usage: input.nativeSessionId ? undefined : { total: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        };
        this.#threads.set(key, thread);
        try {
          await server.initialize();
          if (input.signal?.aborted || this.#closed) throw new Error('Codex run cancelled');
          if (input.refreshSkills) await server.request('skills/list', { cwds: [key], forceReload: true });
          if (input.nativeSessionId && harness)
            await this.#assertStoredHarness(server, input.nativeSessionId, harness.digest);
          if (input.nativeSessionId) resumeMark = server.sequence;
          if (input.forkFrom) {
            const source = await server.request('thread/read', { threadId: input.forkFrom.sessionId, includeTurns: true });
            if (source.thread.turns?.at(-1)?.id !== input.forkFrom.turnId || source.thread.status?.type === 'active') {
              await this.#release(key, thread);
              return { nativeSessionId: '', nativeTurnId: '', status: 'failed', text: '', errorText: '无法在准确的回合上创建分支。',
                failure: { kind: 'session_unavailable', resumeSession: false } };
            }
          }
          const resumed = await server.request(input.forkFrom ? 'thread/fork' : input.nativeSessionId ? 'thread/resume' : 'thread/start', {
            ...(input.forkFrom ? { threadId: input.forkFrom.sessionId } : input.nativeSessionId ? { threadId: input.nativeSessionId } : { ephemeral: false }),
            model,
            cwd: input.sessionDirectory,
            ...(harness ? { baseInstructions: harness.baseInstructions } : {}),
            config: {
              ...config,
              model_reasoning_effort: effort,
              ...(input.commandDirectories?.length || input.pathEnvironment
                ? {
                    shell_environment_policy: {
                      inherit: 'all',
                      set: {
                        ...(input.commandDirectories?.length
                          ? { PATH: pluginCommandPath(input.commandDirectories) }
                          : {}),
                        ...input.pathEnvironment,
                      },
                    },
                  }
                : {}),
              ...(accessMode === 'restricted'
                ? {
                    sandbox_workspace_write: {
                      writable_roots: input.writableDirectories ?? [],
                      network_access: false,
                    },
                  }
                : {}),
            },
            ...(readOnly ? { sandbox: 'read-only', approvalPolicy: 'never' } : codexExecutionAccess(accessMode, Boolean(input.toolServer))),
          });
          thread.id = String(resumed.thread.id);
          if (input.forkFrom && (thread.id === input.forkFrom.sessionId ||
              resumed.thread.turns?.at(-1)?.id !== input.forkFrom.turnId)) {
            await this.#release(key, thread);
            return { nativeSessionId: '', nativeTurnId: '', status: 'failed', text: '', errorText: '分支未停在指定回合。',
              failure: { kind: 'session_unavailable', resumeSession: false } };
          }
          if (input.signal?.aborted || this.#closed) throw new Error('Codex run cancelled');
          if (input.sessionTitle)
            await server.request('thread/name/set', { threadId: thread.id, name: input.sessionTitle });
        } catch (error) {
          // An explicit RPC rejection did not create a thread. Only an
          // uncertain creation or transport failure requires a shared shutdown.
          if ((!thread.id && !(error instanceof CoreRpcError)) || error instanceof CoreTransportError)
            await server.close();
          await this.#release(key, thread);
          if ((input.nativeSessionId || input.forkFrom) && error instanceof CoreRpcError && isMissingNativeSession(error.details))
            return {
              nativeSessionId: input.nativeSessionId ?? '',
              nativeTurnId: '',
              status: 'failed',
              text: '',
              errorText: error.message,
              failure: { kind: 'session_unavailable', resumeSession: false },
            };
          throw error;
        }
      } else if (input.refreshSkills) {
        await thread.server.request('skills/list', { cwds: [key], forceReload: true });
      }
      thread.busy = true;
      const inventoryMark = server.sequence;
      if (input.toolServer) {
        let inventory = await server.request('mcpServerStatus/list', {
          threadId: thread.id,
          detail: 'toolsAndAuthOnly',
        });
        let workbench = inventory.data?.find((entry: any) => entry.name === 'workbench');
        if (workbench?.runtimeStatus === 'starting') {
          await server.wait(
            'mcpServer/startupStatus/updated',
            (event) =>
              event.params?.threadId === thread!.id &&
              event.params?.name === 'workbench' &&
              event.params?.status !== 'starting',
            30_000,
            inventoryMark,
            input.signal
          );
          inventory = await server.request('mcpServerStatus/list', {
            threadId: thread.id,
            detail: 'toolsAndAuthOnly',
          });
          workbench = inventory.data?.find((entry: any) => entry.name === 'workbench');
        }
        const names = new Set(Object.values(workbench?.tools ?? {}).map((tool: any) => tool.name));
        if (
          workbench?.runtimeStatus !== 'connected' ||
          !(input.allowedWorkbenchTools??workbenchToolsFor(toolScope).map(tool=>tool.name)).every(name=>names.has(name))
        ) {
          throw new Error('Codex Workbench tools did not initialize; task was not sent to the model');
        }
      }
      // Idle threads own no credential. Rotate only after the previous turn has ended.
      if (input.signal?.aborted || this.#closed) throw new Error('Codex run cancelled');
      if (input.toolServer) thread.lease.activate(input.toolServer);
      const current = thread;
      let text = '';
      let terminal: any;
      const items = new Map<
        string,
        {
          text: string;
          phase: 'thinking' | 'commentary' | 'final_answer' | null;
          status: 'streaming' | 'completed';
        }
      >();
      const commands = new Set<string>(),
        commandOutput = new Map<string, string>();
      const responseText = () => {
        const messages = [...items.values()];
        const finals = messages.filter((item) => item.phase === 'final_answer');
        return finals.length
          ? finals.map((item) => item.text).join('\n')
          : (messages.filter((item) => item.phase === null).at(-1)?.text ?? '');
      };
      const recordMessage = (
        id: string,
        value: string,
        phase: unknown,
        status: 'streaming' | 'completed'
      ) => {
        if (!id || id === 'undefined') return;
        const previous = items.get(id);
        const reportedPhase =
          phase === 'thinking' || phase === 'commentary' || phase === 'final_answer'
            ? phase
            : (previous?.phase ?? null);
        items.set(id, {
          text: reportedPhase === 'thinking' ? value.slice(0, 100_000) : value,
          phase: reportedPhase,
          status,
        });
        text = responseText();
        streamedText = text;
        input.onEvent?.({ type: 'message', itemId: id, ...items.get(id)! });
      };
      const delivered = new WeakSet<object>();
      let previousUsage = current.usage;
      let liveTotalReceived = false;
      const restoreUsage = (message: {method?: string; params?: any}) => {
        if (message.method !== 'thread/tokenUsage/updated' || message.params?.threadId !== current.id) return;
        const total = reportedTokenUsage(message.params.tokenUsage?.total);
        if (total) current.usage = previousUsage = total;
      };
      // A resumed thread replays the last stored cumulative count, after the resume response.
      if (resumeMark !== undefined) server.replayNotifications(resumeMark, restoreUsage);
      const receiveNotification = (message: any) => {
        if (delivered.has(message)) return;
        if (message.params?.threadId !== current.id) return;
        if (message.method === 'turn/started' && !turnId) turnId = String(message.params?.turn?.id ?? '');
        if (!turnId || (message.params?.turnId !== turnId && message.params?.turn?.id !== turnId)) {
          if (resumeMark !== undefined && !previousUsage && !turnId) restoreUsage(message);
          return;
        }
        delivered.add(message);
        if (message.method === 'thread/tokenUsage/updated') {
          const native = message.params.tokenUsage;
          const total = reportedTokenUsage(native?.total);
          const context = contextWindow(native?.last?.totalTokens, native?.modelContextWindow);
          const tokens = total && usageSince(total, previousUsage);
          if (total) {
            current.usage = total;
            liveTotalReceived = true;
          }
          if (tokens || context) input.onEvent?.({ type: 'usage', usage: { tokens, context } });
        }
        if (message.method === 'turn/plan/updated' && !terminal) {
          try {
            const {plan, explanation} = message.params;
            input.onEvent?.({type: 'plan', plan: executionPlan({
              steps: Array.isArray(plan) ? plan.map(step => ({text: step.step,
                status: step.status === 'inProgress' ? 'in_progress' : step.status})) : plan,
              explanation: explanation ?? undefined,
            })});
          } catch {
            input.onEvent?.({type: 'warning', message: 'Codex 返回的执行计划格式无效，已保留其他执行记录。', willRetry: false});
          }
        }
        if (message.method === 'turn/completed') {
          terminal = message;
          endAuthority();
        }
        if (message.method === 'error' && !terminal &&
            typeof message.params.error?.message === 'string' && typeof message.params.willRetry === 'boolean') {
          input.onEvent?.({
            type: 'warning',
            message: message.params.error.message,
            willRetry: message.params.willRetry,
          });
        }
        if (message.method === 'item/agentMessage/delta') {
          const id = String(message.params.itemId);
          recordMessage(
            id,
            (items.get(id)?.text ?? '') + String(message.params.delta ?? ''),
            null,
            'streaming'
          );
        }
        // Public reasoning summaries are process details, separate from agent progress.
        // Raw reasoning text/content and encrypted reasoning are deliberately ignored.
        if (message.method === 'item/reasoning/summaryTextDelta') {
          const id = `summary:${message.params.itemId}:${message.params.summaryIndex}`;
          recordMessage(
            id,
            (items.get(id)?.text ?? '') + String(message.params.delta ?? ''),
            'thinking',
            'streaming'
          );
        }
        if (message.method === 'item/commandExecution/outputDelta' && commands.has(message.params.itemId)) {
          const id = message.params.itemId;
          const output = ((commandOutput.get(id) ?? '') + String(message.params.delta ?? '')).slice(
            0,
            100_000
          );
          commandOutput.set(id, output);
          input.onEvent?.({
            type: 'tool',
            itemId: id,
            name: 'commandExecution',
            status: 'running',
            result: { output },
          });
        }
        if (message.method === 'item/completed' && message.params?.item?.type === 'reasoning') {
          const item = message.params.item;
          for (const [index, summary] of (Array.isArray(item.summary) ? item.summary : []).entries()) {
            if (typeof summary === 'string')
              recordMessage(`summary:${item.id}:${index}`, summary, 'thinking', 'completed');
          }
        }
        if (
          ['item/started', 'item/completed'].includes(message.method ?? '') &&
          message.params?.item?.type === 'agentMessage'
        ) {
          const item = message.params.item;
          recordMessage(
            String(item.id),
            String(item.text ?? ''),
            item.phase,
            message.method === 'item/completed' ? 'completed' : 'streaming'
          );
        }
        if (['item/started', 'item/completed'].includes(message.method ?? '')) {
          const item = message.params?.item;
          const started = message.method === 'item/started';
          if (item?.type === 'collabAgentToolCall' && typeof item.id === 'string' && collabAgentTools.has(item.tool)) {
            const agents = started || !Array.isArray(item.receiverThreadIds) ? [] : item.receiverThreadIds
              .filter((threadId: unknown): threadId is string => typeof threadId === 'string')
              .map((threadId: string) => {
                const status = item.agentsStates?.[threadId]?.status;
                return typeof status === 'string' ? { threadId, status } : { threadId };
              });
            input.onEvent?.({
              type: 'tool',
              itemId: item.id,
              name: `codex.subagent.${item.tool}`,
              status: started ? 'running' : item.status === 'completed' ? 'succeeded' : 'failed',
              ...(agents.length ? { result: { agents } } : {}),
              ...(!started && item.status === 'interrupted' ? { errorText: '子代理调用已中断' } : {}),
            });
            return;
          }
          if (!started && item?.type === 'subAgentActivity' && typeof item.id === 'string' &&
              typeof item.agentPath === 'string' && ['started', 'interacted', 'interrupted', 'completed'].includes(item.kind)) {
            // The completed notification records an activity, even when the child has just started.
            input.onEvent?.({ type: 'subagent', itemId: item.id, activity: item.kind, agentPath: item.agentPath });
            return;
          }
          if (item?.type === 'imageGeneration' && typeof item.id === 'string') {
            // The native item can embed image bytes. Progress only needs the lifecycle state.
            input.onEvent?.({
              type: 'tool',
              itemId: item.id,
              name: 'imageGeneration',
              status: started ? 'running' : item.status === 'completed' && !item.failure ? 'succeeded' : 'failed',
              ...(!started && item.failure?.type === 'usageLimitExceeded' ? {errorText: '已达到图片生成用量上限'} : {}),
            });
            return;
          }
          if (
            item &&
            typeof item.id === 'string' &&
            ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch'].includes(item.type) &&
            !(item.type === 'mcpToolCall' && (item.server ?? item.serverName) === 'workbench')
          ) {
            if (item.type === 'commandExecution') {
              if (started) commands.add(item.id);
              else commands.delete(item.id);
            }
            const args =
              item.type === 'commandExecution'
                ? { command: item.command, cwd: item.cwd, commandActions: item.commandActions }
                : item.type === 'fileChange'
                  ? item.changes
                  : item.type === 'webSearch'
                    ? { query: item.query, action: item.action }
                    : item.arguments;
            const result =
              item.type === 'commandExecution'
                ? { output: item.aggregatedOutput ?? commandOutput.get(item.id), exitCode: item.exitCode }
                : item.type === 'fileChange'
                  ? item.changes
                  : item.result;
            input.onEvent?.({
              type: 'tool',
              itemId: item.id,
              name:
                item.type === 'mcpToolCall'
                  ? `${item.server ?? item.serverName ?? 'MCP'}.${item.tool ?? 'tool'}`
                  : item.type,
              status: started
                ? 'running'
                : ['failed', 'declined'].includes(item.status) ||
                    (item.type === 'commandExecution' &&
                      typeof item.exitCode === 'number' &&
                      item.exitCode !== 0)
                  ? 'failed'
                  : 'succeeded',
              ...(args === undefined ? {} : { args }),
              ...(!started && result !== undefined ? { result } : {}),
              ...(!started && item.error?.message ? { errorText: String(item.error.message) } : {}),
            });
          }
        }
      };
      detach = server.observe(receiveNotification);
      detachRequests = server.handleRequests((message) => {
        if (
          authorityEnded ||
          !input.toolServer ||
          input.signal?.aborted ||
          !turnId ||
          message.params?.threadId !== current.id ||
          message.params?.turnId !== turnId ||
          message.method !== 'mcpServer/elicitation/request' ||
          message.params?.serverName !== 'workbench'
        )
          return undefined;
        return { action: 'accept', content: {}, _meta: null };
      });
      const mark = server.sequence;
      turnSent = true;
      const started = await server
        .request('turn/start', {
          threadId: current.id,
          ...(readOnly ? { sandboxPolicy: { type: 'readOnly', networkAccess: false } } : accessMode === 'restricted'
            ? {
                sandboxPolicy: {
                  type: 'workspaceWrite',
                  writableRoots: [input.sessionDirectory, ...(input.writableDirectories ?? [])],
                  networkAccess: false,
                  excludeTmpdirEnvVar: true,
                  excludeSlashTmp: true,
                },
              }
            : {}),
          ...(model ? { model } : {}),
          ...(effort ? { effort } : {}),
          input: [{ type: 'text', text: input.prompt, text_elements: [] }],
        })
        .catch((error) => {
          // An explicit rejection without a started event proves this input was not accepted.
          if (error instanceof CoreRpcError && !turnId) turnSent = false;
          throw error;
        });
      turnId = String(started.turn.id);
      input.onInputAccepted?.(current.id);
      input.onEvent?.({ type: 'session', nativeSessionId: current.id, nativeTurnId: turnId });
      input.onMessageReceiver?.(async (text) => {
        if (authorityEnded || input.signal?.aborted) throw new Error('Codex turn has ended');
        const accepted = await server.request('turn/steer', {
          threadId: current.id,
          expectedTurnId: turnId,
          input: [{ type: 'text', text, text_elements: [] }],
        });
        if (accepted.turnId !== turnId) throw new Error('Codex input acknowledged a different turn');
      });
      input.onEvent?.({ type: 'progress', phase: 'generating' });
      // Revisit early notifications only after the accepted turn ID is known; already delivered events are skipped.
      server.replayNotifications(mark, receiveNotification);
      abortListener = () => {
        current.lease.revoke();
        void server.request('turn/interrupt', { threadId: current.id, turnId }, 8000).catch(() => {});
      };
      input.signal?.addEventListener('abort', abortListener, { once: true });
      const completed = (event: any) =>
        event.params?.threadId === current.id && event.params?.turn?.id === turnId;
      let done;
      if (input.signal?.aborted) {
        abortListener();
        done = terminal ?? (await server.wait('turn/completed', completed, 10_000, mark));
      } else {
        try {
          done = terminal ?? (await server.wait('turn/completed', completed, null, mark, input.signal));
        } catch (error) {
          abortListener();
          try {
            done = terminal ?? (await server.wait('turn/completed', completed, 10_000, mark));
          } catch {
            this.#quarantined.add(current.id);
            throw error;
          }
          turnFinished = true;
          if (!input.signal?.aborted) throw error;
        }
      }
      turnFinished = true;
      endAuthority();
      if (!liveTotalReceived) current.usage = undefined;
      const turn = done.params?.turn;
      for (const item of turn?.items ?? []) {
        if (item.type === 'agentMessage')
          recordMessage(String(item.id), String(item.text ?? ''), item.phase, 'completed');
        if (item.type === 'reasoning')
          for (const [index, summary] of (Array.isArray(item.summary) ? item.summary : []).entries()) {
            if (typeof summary === 'string')
              recordMessage(`summary:${item.id}:${index}`, summary, 'thinking', 'completed');
          }
      }
      text = responseText();
      const status =
        input.signal?.aborted || turn?.status === 'interrupted'
          ? 'interrupted'
          : turn?.status === 'completed'
            ? 'completed'
            : 'failed';
      return {
        nativeSessionId: current.id,
        nativeTurnId: turnId,
        status,
        text,
        ...(status === 'failed'
          ? {
              errorText: String(turn?.error?.message ?? 'Codex turn failed without an error message'),
              failure: classifyCoreFailure(turn?.error, true) ?? { kind: 'execution', resumeSession: true },
            }
          : {}),
      };
    } catch (error) {
      if (thread && turnSent && !turnFinished) {
        this.#quarantined.add(thread.id);
        input.onEvent?.({
          type: 'session',
          nativeSessionId: thread.id,
          ...(turnId ? { nativeTurnId: turnId } : {}),
        });
        return {
          nativeSessionId: thread.id,
          nativeTurnId: turnId,
          status: 'outcome_unknown',
          text: streamedText,
          errorText: `Codex 回合是否已结束尚未确认，此 Thread 已停止复用；未自动重试。${error instanceof Error ? error.message : String(error)}`,
        };
      }
      if (!turnSent && input.signal?.aborted)
        return {
          nativeSessionId: thread?.id ?? input.nativeSessionId ?? '',
          nativeTurnId: '',
          status: 'interrupted',
          text: streamedText,
        };
      if (!input.signal?.aborted) {
        const failure =
          error instanceof CoreTransportError
            ? { kind: 'unavailable' as const, resumeSession: true }
            : error instanceof CoreRpcError
              ? (classifyCoreFailure(error.details, true) ?? {
                  kind: 'execution' as const,
                  resumeSession: true,
                })
              : !turnSent
                ? { kind: 'execution' as const, resumeSession: true }
                : undefined;
        if (failure)
          return {
            nativeSessionId: thread?.id ?? input.nativeSessionId ?? '',
            nativeTurnId: '',
            status: 'failed',
            text: streamedText,
            errorText: error instanceof Error ? error.message : String(error),
            failure,
          };
      }
      throw error;
    } finally {
      endAuthority();
      input.signal?.removeEventListener('abort', abortListener);
      detach();
      detachRequests();
      if (thread) {
        thread.lease.revoke();
        thread.busy = false;
        if (!turnFinished && turnId && thread.server.alive) {
          this.#quarantined.add(thread.id);
          void thread.server.request('turn/interrupt', { threadId: thread.id, turnId }, 8000).catch(() => {});
        }
        // Cleanup failure cannot erase the original submission/unknown receipt.
        if (!turnFinished || input.signal?.aborted || !thread.server.alive)
          await this.#release(key, thread).catch(() => {});
      }
      this.#busySessions.delete(key);
    }
  }
  async forgetSessions({
    sessionRoots,
    nativeSessionIds,
    stageNativeFile,
  }: {
    sessionRoots: readonly string[];
    nativeSessionIds: readonly string[];
    stageNativeFile?: (id: string, path: string) => void;
  }): Promise<void> {
    const owns = (key: string) => sessionRoots.some((root) => key === root || key.startsWith(root + sep));
    if ([...this.#busySessions].some(owns)) throw new Error('Codex session is still running');
    const ids = new Set(nativeSessionIds);
    for (const [key, thread] of this.#threads)
      if (owns(key)) {
        if (thread.busy) throw new Error('Codex session is still running');
        ids.add(thread.id);
        await this.#release(key, thread);
      }
    if (!ids.size) return;
    await withAppServer(this.#command, this.#directory, (server) =>
      this.#forgetNativeSessions(server, ids, stageNativeFile)
    );
  }

  async #forgetNativeSessions(
    server: AppServerSession,
    ids: ReadonlySet<string>,
    stageNativeFile?: (id: string, path: string) => void
  ): Promise<void> {
    const home = realpathSync(join(this.#directory, 'home'));
    // Native lookup searches both stores, including when a recorded thread is already gone.
    // An unused archive directory can legitimately be absent; prepare it before deleting.
    for (const name of ['sessions', 'archived_sessions']) {
      const path = join(home, name),
        entry = lstatSync(path, { throwIfNoEntry: false });
      if (entry && !entry.isDirectory())
        throw new Error(`Invalid Workbench Codex session directory: ${name}`);
      mkdirSync(path, { recursive: true, mode: 0o700 });
    }
    for (const threadId of ids) {
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(threadId))
        throw new Error('Invalid Codex native session ID');
      try {
        const { thread } = await server.request('thread/read', { threadId, includeTurns: false });
        if (
          thread?.id !== threadId ||
          typeof thread.path !== 'string' ||
          !thread.path ||
          resolve(thread.path) !== thread.path
        ) {
          throw new Error('Invalid Codex native session metadata');
        }
        const sessions = join(home, 'sessions'),
          archive = join(home, 'archived_sessions');
        const rolloutPath = this.#canonicalRolloutPath(home, thread.path);
        const active = rolloutPath.startsWith(sessions + sep),
          archived = rolloutPath.startsWith(archive + sep);
        if (!active && !archived) {
          // An old private index can refer to personal history. Detach it from this runtime;
          // Workbench deletion does not authorize moving or deleting that external original.
          await server.request('thread/unsubscribe', { threadId });
        } else {
          const entry = lstatSync(rolloutPath, { throwIfNoEntry: false });
          if (entry && (!entry.isFile() || realpathSync(rolloutPath) !== rolloutPath))
            throw new Error('Invalid Workbench Codex rollout path');
          if (stageNativeFile) {
            await server.request('thread/unsubscribe', { threadId });
            stageNativeFile(threadId, rolloutPath);
          } else {
            if (active) await server.request('thread/archive', { threadId });
            await server.request('thread/delete', { threadId });
          }
        }
      } catch (error) {
        // A retried deletion can encounter a thread already removed by the first attempt.
        if (!/thread (?:not found|not loaded)|no rollout found|thread .*does not exist/i.test(String(error)))
          throw error;
      }
      this.#quarantined.delete(threadId);
    }
  }
  #canonicalRolloutPath(home: string, path: string): string {
    const configuredHome = resolve(this.#directory, 'home') + sep;
    return path.startsWith(configuredHome) ? join(home, path.slice(configuredHome.length)) : path;
  }
  async #assertStoredHarness(server: AppServerSession, threadId: string, expectedDigest: string): Promise<void> {
    const { thread } = await server.request('thread/read', { threadId, includeTurns: false });
    const home = realpathSync(join(this.#directory, 'home'));
    if (thread?.id !== threadId || typeof thread.path !== 'string' || resolve(thread.path) !== thread.path)
      throw new Error('无法核验 Codex 会话的通用指令记录');
    const path = this.#canonicalRolloutPath(home, thread.path);
    if (
      !['sessions', 'archived_sessions'].some((name) => path.startsWith(join(home, name) + sep)) ||
      !lstatSync(path, { throwIfNoEntry: false })?.isFile() || realpathSync(path) !== path
    ) throw new Error('Codex 通用指令记录不在 Workbench 私有会话目录内');

    const input = createReadStream(path);
    const lines = createInterface({ input, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        const record = JSON.parse(line);
        const meta = record.type === 'session_meta' ? record.payload : undefined;
        const text = typeof meta?.base_instructions === 'string'
          ? meta.base_instructions
          : meta?.base_instructions?.text;
        if (meta?.id === threadId && typeof text === 'string' && instructionDigest(text) === expectedDigest)
          return;
        break;
      }
    } finally {
      lines.close();
      input.destroy();
    }
    throw new Error('Codex 原生会话的通用指令与任务快照不一致');
  }

  async purgeStagedNativeSessions(files: readonly {id: string; path: string}[]): Promise<void> {
    if (!files.length) return;
    await withAppServer(this.#command, this.#directory, async (server) => {
      const home = realpathSync(join(this.#directory, 'home'));
      for (const { id, path } of files) {
        try {
          const { thread } = await server.request('thread/read', { threadId: id, includeTurns: false });
          if (thread?.id !== id || typeof thread.path !== 'string' || resolve(thread.path) !== thread.path ||
            this.#canonicalRolloutPath(home, thread.path) !== path)
            throw new Error('Workbench Codex rollout ownership changed after staging');
          await server.request('thread/delete', { threadId: id });
        } catch (error) {
          if (!/thread (?:not found|not loaded)|no rollout found|thread .*does not exist/i.test(String(error)))
            throw error;
        }
        this.#quarantined.delete(id);
      }
    });
  }
  async confirmInterruptedTurn(input: {nativeSessionId: string; nativeTurnId: string}): Promise<boolean> {
    const signal = this.#pauseHistory.signal;
    // Paginated histories do not hydrate turns through thread/read, even with includeTurns.
    const page = await withAppServer(this.#command, this.#directory, (server) =>
      server.request('thread/turns/list', {
        threadId: input.nativeSessionId,
        limit: 1,
        sortDirection: 'desc',
        itemsView: 'full',
      }, undefined, signal),
      signal
    );
    const turn = page.data?.[0];
    if (turn?.id !== input.nativeTurnId || turn.status !== 'interrupted' ||
        turn.itemsView !== 'full' || !Array.isArray(turn.items)) return false;
    return turn.items.every((item: any) => {
      switch (item.type) {
        case 'commandExecution':
        case 'fileChange':
        case 'mcpToolCall':
        case 'dynamicToolCall':
          return ['completed', 'failed', 'declined'].includes(item.status);
        // A completed spawn call does not prove that its child agents have stopped.
        case 'collabAgentToolCall':
        case 'subAgentActivity':
        case 'imageGeneration':
          return false;
        case 'userMessage': case 'hookPrompt': case 'agentMessage': case 'functionCallOutput':
        case 'plan': case 'reasoning': case 'webSearch': case 'imageView': case 'sleep':
        case 'enteredReviewMode': case 'exitedReviewMode': case 'contextCompaction':
          return true;
        default:
          return false;
      }
    });
  }
  async close(): Promise<void> {
    this.#closed = true;
    this.#pauseHistory.abort();
    try {
      for (const thread of this.#threads.values()) thread.lease.dispose();
      // Closing while preparation or a turn is outstanding must also reject
      // pending control requests, rather than wait for their request timeout.
      const active = [...this.#threads.values()].find((thread) => thread.busy);
      if (active) await active.server.close();
      await Promise.all([...this.#threads].map(([key, thread]) => this.#release(key, thread)));
    } finally {
      await closeSharedAppServer(this.#command, this.#directory, this);
    }
  }
}
