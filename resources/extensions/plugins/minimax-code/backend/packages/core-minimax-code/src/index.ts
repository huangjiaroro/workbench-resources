import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPinnedClient } from '../../core-sdk/src/client-revision.ts';
import { CorePreparationError, isMissingNativeSession, preparationError } from '../../core-sdk/src/failure.ts';
import { CoreRpcError, CoreRpcProcess } from '../../core-sdk/src/rpc-process.ts';
import { contextWindow, reportedTokenUsage } from '../../core-sdk/src/token-usage.ts';
import { ToolLease } from '../../core-sdk/src/tool-lease.ts';
import type { CoreAdapter, CoreModel, CoreRunInput, CoreRunResult } from '../../core-sdk/src/types.ts';
import { executionPlan } from '../../workbench-protocol/src/execution-plan.ts';

export const miniMaxDataDirectory = (runtime: string) => join(runtime, 'profile');
const strings = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

class MiniMaxServer extends CoreRpcProcess {
  constructor(command: string, runtime: string, env?: NodeJS.ProcessEnv) {
    const profile = miniMaxDataDirectory(runtime);
    mkdirSync(profile, { recursive: true, mode: 0o700 });
    super(command, ['acp'], join(runtime, 'server'), {
      name: 'MiniMax Code ACP', jsonrpc: true, env: { ...env, MINIMAX_DATA_DIR: profile, MINIMAX_PROFILE: undefined, MCODE_PROVIDER_API_KEY: undefined },
    });
  }
  async initialize(signal?: AbortSignal): Promise<void> {
    const result = await this.request('initialize', {
      protocolVersion: 1, clientCapabilities: {},
      clientInfo: { name: 'zero-point-workbench', version: '0.1.0' },
    }, 15_000, signal);
    if (result?.protocolVersion !== 1 || !result.agentCapabilities?.sessionCapabilities?.resume ||
        !result.agentCapabilities?.sessionCapabilities?.close)
      throw new Error('需要支持 session/resume 和 session/close 的 MiniMax Code ACP 客户端');
  }
}

function modelCatalog(result: any): CoreModel[] {
  if (!Array.isArray(result?.models?.availableModels)) return [];
  return result.models.availableModels.flatMap((item: any) => {
    if (!strings(item?.modelId) || !strings(item.name)) return [];
    const meta = item._meta?.['minimax-code/model'];
    const effort = meta?.thinking;
    const values: string[] = Array.isArray(effort?.effortOptions)
      ? [...new Set<string>(effort.effortOptions.filter(strings))] : [];
    return [{
      id: item.modelId, displayName: item.name, isDefault: item.modelId === result.models.currentModelId,
      defaultReasoningEffort: values.includes(effort?.defaultEffort) ? effort.defaultEffort : null,
      supportedReasoningEfforts: values.map(reasoningEffort => ({ reasoningEffort, description: reasoningEffort })),
      effortSource: values.length ? 'protocol' : 'unreported',
    } satisfies CoreModel];
  });
}

export async function probeMiniMaxModels(command: string, runtime: string, signal: AbortSignal): Promise<CoreModel[]> {
  const server = new MiniMaxServer(command, runtime);
  try {
    await server.initialize(signal);
    // MiniMax reserves the session here; the profile gets no conversation until a prompt.
    const result = await server.request('session/new', { cwd: join(runtime, 'server'), mcpServers: [] }, 20_000, signal);
    if (!strings(result?.sessionId)) throw new Error('MiniMax Code 未返回探测会话');
    await server.request('session/close', { sessionId: result.sessionId }, 5_000, signal);
    return modelCatalog(result);
  } finally { await server.close(); }
}

function safeError(error: unknown): string {
  if (error instanceof CoreRpcError) {
    const rpc = error.details as { message?: unknown; code?: unknown } | undefined;
    const message = typeof rpc?.message === 'string' ? rpc.message : '';
    const data = JSON.stringify(error.details);
    if (/auth(?:entication)?[_ -]required|login[_ -]required|sign in to minimax|not authenticated|not logged in/i.test(data))
      return 'MiniMax Code 未登录或认证失效。请在引擎页打开官方登录窗口，再重试。';
    return message.replace(/Bearer\s+\S+|\bsk-[A-Za-z0-9_-]+/gi, '[redacted]').slice(0, 300) || 'MiniMax Code 拒绝了 ACP 请求';
  }
  return error instanceof Error ? error.message : 'MiniMax Code 执行失败';
}

export function miniMaxNeedsLogin(error: unknown): boolean {
  return safeError(error).includes('未登录或认证失效');
}

/** One active turn per ACP process until vendor multi-session isolation is verified. */
export class MiniMaxCodeAdapter implements CoreAdapter {
  readonly id = 'minimax-code' as const;
  readonly #processes = new Map<string, MiniMaxServer>();
  #closed = false;
  readonly #command: string;
  readonly #runtime: string;
  constructor(command: string | undefined, runtime: string) {
    this.#command = command ?? 'mcode';
    this.#runtime = runtime;
  }

  runtimeStatus() {
    return { coreId: this.id, processCount: this.#processes.size, activeSessions: this.#processes.size, idleSessions: 0 };
  }

  async run(input: CoreRunInput): Promise<CoreRunResult> {
    if (this.#closed || input.signal?.aborted) throw new CorePreparationError('MiniMax Code 执行已取消');
    if (input.accessMode !== 'full-access' || input.evidenceOnly)
      throw new CorePreparationError('MiniMax Code 预览只支持显式选择完全访问，不用于受限或后台证据任务');
    if (input.forkFrom) throw new CorePreparationError('MiniMax Code 预览不支持按回合原生分叉');
    if (this.#processes.has(input.sessionDirectory)) throw new CorePreparationError('MiniMax Code 会话正在运行');
    if (input.clientRevision === 'missing') throw new CorePreparationError('请在引擎页设置本机 mcode 可执行文件的绝对路径');
    assertPinnedClient(this.#command, input.clientRevision);
    const turnKey = randomUUID();
    const lease = input.toolServer ? new ToolLease(join(this.#runtime, 'tool-bindings')) : undefined;
    const server = new MiniMaxServer(this.#command, this.#runtime, {
      ...input.pathEnvironment,
      ...(input.commandDirectories?.length ? { PATH: [...input.commandDirectories, process.env.PATH ?? ''].join(delimiter) } : {}),
    });
    this.#processes.set(input.sessionDirectory, server);
    let sessionId = input.nativeSessionId ?? '';
    let sent = false, accepted = false, resumePending = false, cancelTimer: NodeJS.Timeout | undefined;
    let detach = () => {};
    let text = '', thought = '', segment = '', segmentIndex = 0;
    const messages: string[] = [];
    const calls = new Map<string, string>();
    const emit = input.onEvent;
    const finish = (phase: 'commentary' | 'final_answer') => {
      if (!segment) return;
      emit?.({ type: 'message', itemId: segment, text, phase, status: 'completed' });
      messages.push(text);
      text = ''; segment = '';
    };
    const accept = () => {
      if (accepted) return;
      accepted = true;
      emit?.({ type: 'session', nativeSessionId: sessionId });
      input.onInputAccepted?.(sessionId);
    };
    const cancel = () => {
      if (!sent || !server.alive) return;
      try { server.notify('session/cancel', { sessionId }); } catch { return; }
      cancelTimer ??= setTimeout(() => void server.close().catch(() => {}), 5000);
    };
    try {
      emit?.({ type: 'progress', phase: 'initializing' });
      await server.initialize(input.signal);
      server.handleRequests(request => {
        if (request.method !== 'session/request_permission') return undefined;
        const params = request.params;
        // Only a live, explicitly full-access turn can approve an individual call.
        const allow = sent && params?.sessionId === sessionId && !input.signal?.aborted;
        const option = allow && Array.isArray(params.options)
          ? params.options.find((option: any) => option?.kind === 'allow_once' && strings(option.optionId)) : undefined;
        return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } };
      });
      const mcpServers = lease ? [{
        name: 'workbench', command: process.execPath,
        args: [fileURLToPath(new URL('../../core-sdk/src/mcp-server.mjs', import.meta.url)), this.id],
        env: [{ name: 'WORKBENCH_TOOL_BINDING', value: lease.path },
          ...(input.allowedWorkbenchTools ? [{ name: 'WORKBENCH_TOOL_ALLOWLIST', value: input.allowedWorkbenchTools.join(',') }] : [])],
      }] : [];
      resumePending = !!sessionId;
      const state = await server.request(resumePending ? 'session/resume' : 'session/new', {
        ...(resumePending ? { sessionId } : {}), cwd: input.sessionDirectory, mcpServers,
      }, 30_000, input.signal);
      resumePending = false;
      if (!state || (sessionId && state.sessionId !== undefined && state.sessionId !== sessionId))
        throw new Error('MiniMax Code 返回了不匹配的会话，未发送输入');
      if (!sessionId) {
        if (!strings(state.sessionId)) throw new Error('MiniMax Code 未返回会话标识');
        sessionId = state.sessionId;
      }
      if (input.model) await server.request('session/set_model', { sessionId, modelId: input.model }, 15_000, input.signal);
      if (input.reasoningEffort) await server.request('session/set_config_option', {
        sessionId, configId: 'thinkingEffort', value: input.reasoningEffort,
      }, 15_000, input.signal);
      if (lease && input.toolServer) lease.activate(input.toolServer);

      detach = server.observe((notification) => {
        if (!sent || notification.method !== 'session/update' || notification.params?.sessionId !== sessionId) return;
        const update = notification.params.update;
        if (!update) return;
        const kind = update.sessionUpdate;
        if (['user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update'].includes(kind)) accept();
        if (kind === 'agent_message_chunk' && update.content?.type === 'text' && typeof update.content.text === 'string') {
          segment ||= turnKey + ':message:' + segmentIndex++;
          text += update.content.text;
          emit?.({ type: 'message', itemId: segment, text, phase: null, status: 'streaming' });
        } else if (kind === 'agent_thought_chunk' && update.content?.type === 'text' && typeof update.content.text === 'string') {
          thought = (thought + update.content.text).slice(0, 100_000);
          emit?.({ type: 'message', itemId: turnKey + ':thought', text: thought, phase: 'thinking', status: 'streaming' });
        } else if ((kind === 'tool_call' || kind === 'tool_call_update') && strings(update.toolCallId)) {
          if (kind === 'tool_call' && !calls.has(update.toolCallId)) finish('commentary');
          const name = strings(update.title) ? update.title : calls.get(update.toolCallId) ?? 'MiniMax Code';
          calls.set(update.toolCallId, name);
          emit?.({ type: 'tool', itemId: turnKey + ':' + update.toolCallId, name,
            status: update.status === 'completed' ? 'succeeded' : update.status === 'failed' ? 'failed' : 'running',
            args: update.rawInput, result: update.rawOutput });
        } else if (kind === 'usage_update') {
          const context = contextWindow(update.used, update.size);
          if (context) emit?.({ type: 'usage', usage: { context } });
        } else if (kind === 'plan' && Array.isArray(update.entries)) {
          emit?.({ type: 'plan', plan: executionPlan({ steps: update.entries.flatMap((entry: any) =>
            typeof entry?.content === 'string' && ['pending','in_progress','completed'].includes(entry.status)
              ? [{ text: entry.content, status: entry.status }] : []) }) });
        }
      });
      if (input.signal?.aborted || this.#closed) throw new Error('MiniMax Code 执行已取消');
      input.signal?.addEventListener('abort', cancel, { once: true });
      const prompt = input.harness && !input.nativeSessionId
        ? input.harness.baseInstructions + '\n\n' + input.prompt : input.prompt;
      emit?.({ type: 'progress', phase: 'waiting_response' });
      if (input.signal?.aborted) throw new Error('MiniMax Code 执行已取消');
      sent = true;
      const result = await server.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] }, null);
      finish('final_answer');
      if (thought) emit?.({ type: 'message', itemId: turnKey + ':thought', text: thought, phase: 'thinking', status: 'completed' });
      const usage = reportedTokenUsage({
        inputTokens: result?.usage?.inputTokens, outputTokens: result?.usage?.outputTokens,
        totalTokens: result?.usage?.totalTokens,
        cachedInputTokens: result?.usage?.cachedReadTokens, cacheWriteInputTokens: result?.usage?.cacheWriteTokens,
      });
      if (usage) emit?.({ type: 'usage', usage: { tokens: usage } });
      if (result?.stopReason === 'end_turn') accept();
      const status = result?.stopReason === 'end_turn' ? 'completed' :
        result?.stopReason === 'cancelled' ? 'interrupted' :
        ['max_tokens','max_turn_requests','refusal'].includes(result?.stopReason) ? 'failed' : 'outcome_unknown';
      const turnId = result?._meta?.['minimax-code/turn']?.turnId;
      if (accepted && strings(turnId)) emit?.({ type: 'session', nativeSessionId: sessionId, nativeTurnId: turnId });
      return { status, nativeSessionId: sessionId, nativeTurnId: strings(turnId) ? turnId : turnKey, text: messages.join('\n\n'),
        ...(status === 'failed' ? { errorText: 'MiniMax Code 停止：' + result.stopReason } : {}) };
    } catch (error) {
      const errorText = safeError(error);
      if (!sent && !input.signal?.aborted) {
        const details = error instanceof CoreRpcError ? error.details : error;
        if (resumePending && (isMissingNativeSession(details) || (details as any)?.code === -32002))
          throw new CorePreparationError('原 MiniMax Code 会话已不可用，未自动创建新会话；可另开工作台对话');
        if (miniMaxNeedsLogin(error)) throw new CorePreparationError(errorText, 'authentication');
        throw preparationError(error instanceof CoreRpcError ? new Error(errorText) : error);
      }
      // Once submitted, a disconnected process gives no safe receipt for retry.
      return { status: sent && !(error instanceof CoreRpcError) ? 'outcome_unknown' : input.signal?.aborted ? 'interrupted' : 'failed',
        nativeSessionId: sessionId, nativeTurnId: turnKey, text: [...messages, text].filter(Boolean).join('\n\n'), errorText };
    } finally {
      sent = false;
      detach();
      input.signal?.removeEventListener('abort', cancel);
      clearTimeout(cancelTimer);
      try { input.onTurnEnd?.(); }
      finally {
        try {
          lease?.revoke();
          if (sessionId && server.alive)
            await server.request('session/close', { sessionId }, 5000).catch(() => {});
        } finally { await server.close().finally(() => this.#processes.delete(input.sessionDirectory)); }
      }
    }
  }

  async close(): Promise<void> {
    this.#closed = true;
    await Promise.all([...this.#processes.values()].map(server => server.close()));
  }
}
