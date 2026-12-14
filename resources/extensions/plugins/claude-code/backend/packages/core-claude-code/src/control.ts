import {
  managedClient,
  lockedClient,
  prepareClient,
} from "../../shared/clients.ts";
import type { EngineControl } from "../../core-sdk/src/engine-control.ts";
import {
  claudeConnectionSummary,
  defaultClaudeSettingsPath,
} from "./connection.ts";

export const claudeCodeControl: EngineControl = {
  command: (context) =>
    process.env.CLAUDE_CLI ??
    (context
      ? managedClient(context.runtimeRoot, "claude-code", "claude")
      : process.platform === "win32"
        ? "claude.exe"
        : "claude"),
  async prepare(context) {
    if (context.command || process.env.CLAUDE_CLI) return;
    const entry = lockedClient("claude-code");
    await prepareClient({
      id: "claude-code",
      binary: "claude",
      entry,
      runtimeRoot: context.runtimeRoot,
      target: `${process.platform}-${process.arch}`,
      signal: context.signal,
    });
  },
  metadataEnvironment: { DISABLE_AUTOUPDATER: "1", DISABLE_UPDATES: "1" },
  authenticationSource: "shared",
  connection: {
    defaultSource: defaultClaudeSettingsPath,
    read: claudeConnectionSummary,
    modelsDetail:
      "来自本机连接配置；实际可用性由模型回合验证，思考强度取 CLI --effort 的会话档位。",
  },
  selectionIssue: ({ accessMode }) =>
    process.platform === "win32" && accessMode !== "full-access"
      ? {
          code: "engine_access_unsupported",
          message:
            "Windows 原生 Claude 暂不支持受限执行，请先明确选择完全访问。",
        }
      : undefined,
  login: ({ connectionSource }) => ({
    kind: "file",
    path: connectionSource ?? defaultClaudeSettingsPath(),
  }),
  async probe({ connectionSource, previous }) {
    try {
      const connection = claudeConnectionSummary(connectionSource);
      const connectionStatus =
        connection.revision === previous.connectionRevision &&
        previous.connectionStatus === "verified"
          ? "verified"
          : "configured";
      return {
        connection,
        connectionStatus,
        models: connection.models,
        modelsDetail: this.connection!.modelsDetail,
        authentication: {
          status: connectionStatus === "verified" ? "authenticated" : "unknown",
          method: "共享外部 Token",
          detail:
            connectionStatus === "verified"
              ? "相同配置下的模型调用已验证。"
              : "外部 Token 已配置，尚未验证实际调用；无需 Anthropic 账号登录。",
        },
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Claude 连接配置未就绪";
      return {
        connectionStatus: "unconfigured",
        authentication: {
          status: "unknown",
          method: "共享外部 Token",
          detail: message,
        },
        error: message,
      };
    }
  },
};
