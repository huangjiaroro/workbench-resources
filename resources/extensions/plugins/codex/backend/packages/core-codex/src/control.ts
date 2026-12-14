import { assertCodexPackage } from "./client-package.ts";
import {
  managedClient,
  lockedClient,
  prepareClient,
} from "../../shared/clients.ts";
import type {
  EngineControl,
  EngineAuthentication,
} from "../../core-sdk/src/engine-control.ts";
import { needsEngineLogin } from "../../core-sdk/src/engine-control.ts";
import { probeCodexModels } from "./index.ts";

export const codexControl: EngineControl = {
  command: (context) =>
    process.env.CODEX_CLI ??
    (context
      ? managedClient(context.runtimeRoot, "codex", "codex")
      : process.platform === "win32"
        ? "codex.exe"
        : "codex"),
  async prepare(context) {
    if (context.command || process.env.CODEX_CLI) return;
    const entry = lockedClient("codex");
    await prepareClient({
      id: "codex",
      binary: "codex",
      entry,
      runtimeRoot: context.runtimeRoot,
      target: `${process.platform}-${process.arch}`,
      signal: context.signal,
      verify: (directory) => assertCodexPackage(directory, entry.version),
    });
  },
  metadataEnvironment: { DISABLE_AUTOUPDATER: "1", DISABLE_UPDATES: "1" },
  authenticationSource: "shared",
  login: ({ command }) => ({ kind: "command", command, args: ["login"] }),
  async probe({ command, signal, invoke }) {
    const result = await invoke(command, ["login", "status"]);
    let authentication: EngineAuthentication | undefined;
    if (result.code === 0 && /Logged in using /i.test(result.text))
      authentication = {
        status: "authenticated",
        method: /ChatGPT/i.test(result.text)
          ? "ChatGPT"
          : /API key/i.test(result.text)
            ? "API Key"
            : "官方凭据",
        detail: "官方 login status 确认已有登录；实际执行仍由 CLI 验证。",
      };
    else if (needsEngineLogin(result.text))
      authentication = {
        status: "unauthenticated",
        detail: "官方 CLI 明确提示需要登录。",
      };
    let error = authentication
      ? undefined
      : "本次认证探测未成功，未更改上次认证记录；可直接尝试对话或手动重新探测。";
    const controller = new AbortController(),
      abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    const timer = setTimeout(abort, 60_000);
    try {
      if (result.code !== 0 && authentication?.status === "unauthenticated")
        throw Error("Login required");
      const models = await probeCodexModels(command, controller.signal);
      return {
        authentication,
        models,
        modelsDetail: "来自 Codex model/list，思考强度按模型返回",
        error,
      };
    } catch {
      error =
        authentication?.status === "unauthenticated"
          ? "CLI 提示需要登录；登录后可直接重试对话，也可手动刷新模型目录。"
          : "本次模型探测未成功，保留上次目录；可检查 CLI 登录或网络后重试。";
      return { authentication, error };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  },
};
