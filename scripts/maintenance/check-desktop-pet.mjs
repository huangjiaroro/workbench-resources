import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { workbenchRoot } from "../lib/workbench.mjs";
const require = createRequire(join(workbenchRoot, "apps/desktop/package.json")),
  ts = require("typescript");
const root = fileURLToPath(
  new URL(
    "../../resources/extensions/plugins/workbench.desktop-pet/",
    import.meta.url,
  ),
);
const desktop = join(workbenchRoot, "apps/desktop"),
  config = ts.readConfigFile(
    join(desktop, "tsconfig.json"),
    ts.sys.readFile,
  ).config;
const files = [
  join(root, "host.ts"),
  join(desktop, "src/vite-env.d.ts"),
  ...readdirSync(join(root, "src"))
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(root, "src", name)),
];
const types = (id) =>
  dirname(require.resolve("@types/" + id + "/package.json"));
const directory = mkdtempSync(join(tmpdir(), "workbench-pet-types-"));
try {
  writeFileSync(
    join(directory, "tsconfig.json"),
    JSON.stringify({
      ...config,
      include: [],
      files,
      compilerOptions: {
        ...config.compilerOptions,
        lib: ["ES2022", "DOM"],
        typeRoots: [
          join(workbenchRoot, "node_modules/@types"),
          join(desktop, "node_modules/@types"),
        ],
        paths: {
          "@workbench/protocol/*": [
            join(workbenchRoot, "packages/workbench-protocol/src/*"),
          ],
          "@workbench/conversation-ui/*": [
            join(workbenchRoot, "packages/conversation-ui/src/*"),
          ],
          react: [join(types("react"), "index.d.ts")],
          "react/*": [join(types("react"), "*")],
          "react-dom/*": [join(types("react-dom"), "*")],
        },
      },
    }),
  );
  execFileSync(
    process.execPath,
    [
      require.resolve("typescript/bin/tsc"),
      "--project",
      join(directory, "tsconfig.json"),
    ],
    { stdio: "inherit" },
  );
  console.log("Desktop pet plugin types checked");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
