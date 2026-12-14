import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { workbenchRoot, importWorkbenchModule } from "../lib/workbench.mjs";
const root = fileURLToPath(
  new URL(
    "../../resources/extensions/plugins/workbench.desktop-pet/",
    import.meta.url,
  ),
);
const require = createRequire(join(workbenchRoot, "apps/desktop/package.json"));
const { build } = await import(pathToFileURL(require.resolve("vite")));
const { default: react } = await import(
  pathToFileURL(require.resolve("@vitejs/plugin-react"))
);
const { reactRuntime } = await importWorkbenchModule(
  "packages/conversation-ui/build/react-runtime.ts",
);
const runtime = reactRuntime(
  pathToFileURL(join(workbenchRoot, "apps/desktop/package.json")).href,
);
await build({
  configFile: false,
  root,
  base: "./",
  logLevel: "warn",
  plugins: [react(), runtime.plugin],
  resolve: {
    alias: [
      ...runtime.alias,
      {
        find: "@workbench/conversation-ui",
        replacement: join(workbenchRoot, "packages/conversation-ui/src"),
      },
      {
        find: "@workbench/protocol",
        replacement: join(workbenchRoot, "packages/workbench-protocol/src"),
      },
    ],
    dedupe: ["react", "react-dom"],
  },
  build: {
    outDir: join(root, "frontend"),
    emptyOutDir: true,
    target: "es2022",
    assetsInlineLimit: 0,
  },
});
const ts = require("typescript");
mkdirSync(join(root,'backend'),{recursive:true});
const source=ts.transpileModule(readFileSync(join(root,'host.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
writeFileSync(join(root,'backend/index.mjs'),source);
console.log('Built workbench.desktop-pet directory package');
