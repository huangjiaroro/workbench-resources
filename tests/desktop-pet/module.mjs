import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { workbenchRoot } from "../../scripts/lib/workbench.mjs";
export const desktop = createRequire(
  join(workbenchRoot, "apps/desktop/package.json"),
);
export const shared = createRequire(
  join(workbenchRoot, "packages/conversation-ui/package.json"),
);
const root = fileURLToPath(
  new URL(
    "../../resources/extensions/plugins/workbench.desktop-pet/",
    import.meta.url,
  ),
);
const cache = new Map();
export async function buildModule(entry) {
  if (cache.has(entry)) return cache.get(entry);
  const { build } = await import(desktop.resolve("vite")),
    { default: react } = await import(desktop.resolve("@vitejs/plugin-react"));
  const built = await build({
    configFile: false,
    root,
    logLevel: "silent",
    plugins: [react()],
    resolve: {
      alias: [
        {
          find: "@workbench/conversation-ui",
          replacement: join(workbenchRoot, "packages/conversation-ui/src"),
        },
        {
          find: "@workbench/protocol",
          replacement: join(workbenchRoot, "packages/workbench-protocol/src"),
        },
      ],
    },
    build: {
      ssr: join(root, "src", entry),
      write: false,
      rolldownOptions: {
        external: [/^react(?:\/|$)/],
        output: { format: "cjs" },
      },
    },
  });
  const code = built.output.find(
    (chunk) => chunk.type === "chunk" && chunk.isEntry,
  ).code;
  cache.set(entry, code);
  return code;
}

export function parentBridge(window) {
  const parent = {
    postMessage(value) {
      if (value.type !== "workbench.desktop.request") return;
      Promise.resolve()
        .then(() => window.desktopFixture.invoke(value.method, value.input))
        .then(
          (result) =>
            window.dispatchEvent(
              new window.MessageEvent("message", {
                source: parent,
                data: {
                  type: "workbench.desktop.result",
                  id: value.id,
                  result,
                },
              }),
            ),
          (error) =>
            window.dispatchEvent(
              new window.MessageEvent("message", {
                source: parent,
                data: {
                  type: "workbench.desktop.result",
                  id: value.id,
                  error: String(error),
                },
              }),
            ),
        );
    },
  };
  return parent;
}
