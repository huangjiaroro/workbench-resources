import {
  managedClient,
  lockedClient,
  prepareClient,
} from "../../shared/clients.ts";
import type { CoreModel } from "../../core-sdk/src/types.ts";
import type {
  EngineControl,
  EngineAuthentication,
} from "../../core-sdk/src/engine-control.ts";
import { needsEngineLogin } from "../../core-sdk/src/engine-control.ts";

function antigravityModels(output: string): CoreModel[] {
  const groups = new Map<string, CoreModel>();
  for (const line of output.replace(/\u001b\[[0-9;]*m/g, "").split("\n")) {
    const entry = /^((?:gemini|claude|gpt)-[^\s]+)\s+(.+?)\s*$/.exec(line);
    if (!entry) continue;
    const [, model, displayName] = entry;
    const variant = /^(.*)-(low|medium|high|max)$/.exec(model!);
    const id = variant?.[1] ?? model!;
    const previous = groups.get(id);
    const effort = variant?.[2];
    groups.set(id, {
      id,
      displayName: effort
        ? displayName!.replace(/\s*\((?:Low|Medium|High|Max)\)\s*$/i, "")
        : displayName!,
      isDefault: false,
      defaultReasoningEffort:
        previous?.defaultReasoningEffort ?? effort ?? null,
      supportedReasoningEfforts: [
        ...(previous?.supportedReasoningEfforts ?? []),
        ...(effort
          ? [{ reasoningEffort: effort, description: displayName! }]
          : []),
      ],
      effortSource: effort ? "model-variant" : "unreported",
    });
  }
  if (!groups.size) throw new Error("Antigravity 未返回可识别的模型目录");
  return [...groups.values()];
}

export const antigravityControl: EngineControl = {
  command: (context) =>
    process.env.AGY_CLI ??
    (context
      ? managedClient(context.runtimeRoot, "antigravity", "agy")
      : process.platform === "win32"
        ? "agy.exe"
        : "agy"),
  async prepare(context) {
    if (context.command || process.env.AGY_CLI) return;
    const entry = lockedClient("antigravity");
    await prepareClient({
      id: "antigravity",
      binary: "agy",
      entry,
      runtimeRoot: context.runtimeRoot,
      target: `${process.platform}-${process.arch}`,
      signal: context.signal,
    });
  },
  metadataEnvironment: {
    DISABLE_AUTOUPDATER: "1",
    DISABLE_UPDATES: "1",
    AGY_CLI_DISABLE_AUTO_UPDATE: "true",
  },
  authenticationSource: "shared",
  login: ({ command }) => ({ kind: "command", command, args: [] }),
  async probe({ command, invoke }) {
    const result = await invoke(command, ["models"]);
    let authentication: EngineAuthentication | undefined;
    if (
      result.code === 0 &&
      /^(?:gemini|claude|gpt)-[^\s]+\s+\S/m.test(result.text)
    )
      authentication = {
        status: "authenticated",
        method: "官方 CLI",
        detail: "官方 models 命令确认已有登录；实际执行仍由 CLI 验证。",
      };
    else if (needsEngineLogin(result.text))
      authentication = {
        status: "unauthenticated",
        detail: "官方 CLI 明确提示需要登录。",
      };
    try {
      if (result.code !== 0) throw Error("Antigravity 模型探测失败");
      return {
        authentication,
        models: antigravityModels(result.text),
        modelsDetail:
          "来自 Antigravity models，思考强度按已返回的模型变体提供；未报告的强度不列入选项",
      };
    } catch {
      return {
        authentication,
        error:
          authentication?.status === "unauthenticated"
            ? "CLI 提示需要登录；登录后可直接重试对话，也可手动刷新模型目录。"
            : "本次模型探测未成功，保留上次目录；可检查 CLI 登录或网络后重试。",
      };
    }
  },
};
