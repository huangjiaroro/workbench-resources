import { prepareClient } from "../../resources/extensions/shared/engines/clients.ts";
import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  copyFileSync,
  statSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { assertCodexPackage } from "../../resources/extensions/plugins/codex/backend/packages/core-codex/src/client-package.ts";
import { codexCodeModeSmoke } from "./codex-code-mode-smoke.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const lockPath = join(
    root,
    "resources/extensions/shared/engines/engine-clients.lock.json",
  ),
  cache = join(root, ".cache/engine-clients");
const targets = {
  "darwin-arm64": {
    platform: "darwin",
    arch: "arm64",
    assets: [
      "codex-package-aarch64-apple-darwin.tar.gz",
      "agy_cli_mac_arm64.tar.gz",
      "claude-darwin-arm64.tar.gz",
    ],
  },
  "win32-x64": {
    platform: "win32",
    arch: "x64",
    assets: [
      "codex-package-x86_64-pc-windows-msvc.tar.gz",
      "agy_cli_windows_x64.zip",
      "claude-win32-x64.zip",
    ],
  },
};
const clients = [
  {
    id: "codex",
    repo: "openai/codex",
    binary: "codex",
    license:
      "https://raw.githubusercontent.com/openai/codex/rust-v{version}/LICENSE",
    licenseFile: "LICENSE",
  },
  {
    id: "antigravity",
    repo: "google-antigravity/antigravity-cli",
    binary: "agy",
    license: "https://antigravity.google/terms/",
    licenseFile: "TERMS.html",
  },
  {
    id: "claude-code",
    repo: "anthropics/claude-code",
    binary: "claude",
    license:
      "https://raw.githubusercontent.com/anthropics/claude-code/v{version}/LICENSE.md",
    licenseFile: "LICENSE.md",
  },
];
async function response(url) {
  const result = await fetch(url, {
    headers: { "User-Agent": "zero-point-workbench-packaging" },
    signal: AbortSignal.timeout(300000),
  });
  if (!result.ok)
    throw new Error(`Official download HTTP ${result.status}: ${url}`);
  return result;
}
async function hash(path) {
  const d = createHash("sha256");
  for await (const b of createReadStream(path)) d.update(b);
  return d.digest("hex");
}
export async function prepareEngineClients({
  refresh = false,
  target = `${process.platform}-${process.arch}`,
} = {}) {
  const spec = targets[target];
  if (!spec) throw new Error(`Unsupported client target: ${target}`);
  const runtime = join(cache, "runtime", target),
    extension = spec.platform === "win32" ? ".exe" : "";
  mkdirSync(cache, { recursive: true });
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  if (lock.formatVersion !== 2) throw new Error("Unsupported client lock");
  if (refresh) {
    const refreshIds = Array.isArray(refresh)
      ? refresh
      : clients.map((client) => client.id);
    if (
      !refreshIds.length ||
      refreshIds.some((id) => !clients.some((client) => client.id === id))
    )
      throw new Error("Unknown client selected for refresh");
    const entries = { ...lock.targets[target]?.clients };
    for (const [i, c] of clients.entries()) {
      if (!refreshIds.includes(c.id)) continue;
      const release = await (
        await response(`https://api.github.com/repos/${c.repo}/releases/latest`)
      ).json();
      const asset = release.assets.find((a) => a.name === spec.assets[i]);
      if (
        release.draft ||
        release.prerelease ||
        !asset ||
        !/^sha256:[a-f0-9]{64}$/.test(asset.digest ?? "")
      )
        throw new Error(`Missing official release/checksum for ${c.id}`);
      entries[c.id] = {
        version: release.tag_name.replace(/^(rust-v|v)/, ""),
        asset: asset.name,
        url: asset.browser_download_url,
        archiveSha256: asset.digest.slice(7),
        releaseUrl: release.html_url,
        publishedAt: release.published_at,
      };
    }
    lock.targets[target] = {
      platform: spec.platform,
      arch: spec.arch,
      checkedAt: new Date().toISOString(),
      clients: entries,
    };
    writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
  }
  const selected = lock.targets[target];
  if (
    !selected ||
    selected.platform !== spec.platform ||
    selected.arch !== spec.arch
  )
    throw new Error("Client lock target mismatch");
  const manifest = {
    formatVersion: 1,
    platform: spec.platform,
    arch: spec.arch,
    checkedAt: selected.checkedAt,
    clients: {},
  };
  for (const [i, c] of clients.entries()) {
    const entry = selected.clients[c.id];
    if (
      !entry ||
      entry.asset !== spec.assets[i] ||
      !/^[a-f0-9]{64}$/.test(entry.archiveSha256) ||
      !/^\d+\.\d+\.\d+$/.test(entry.version) ||
      !entry.url.startsWith(
        `https://github.com/${c.repo}/releases/download/`,
      ) ||
      !entry.url.endsWith("/" + entry.asset)
    )
      throw new Error(`Invalid client lock: ${c.id}`);
    const binary = await prepareClient({
      id: c.id,
      binary: c.binary,
      entry,
      runtimeRoot: runtime,
      target,
      signal: new AbortController().signal,
      ...(c.id === "codex"
        ? {
            verify: (directory) =>
              assertCodexPackage(
                directory,
                entry.version,
                spec.platform,
                spec.arch,
              ),
          }
        : {}),
    });
    const destination = dirname(dirname(binary));
    const licenseUrl = c.license.replace("{version}", entry.version),
      licenseCache = join(cache, `${c.id}-${entry.version}-${c.licenseFile}`);
    if (!existsSync(licenseCache))
      writeFileSync(licenseCache, await (await response(licenseUrl)).text());
    copyFileSync(licenseCache, join(destination, c.licenseFile));
    const native =
      process.platform === spec.platform && process.arch === spec.arch;
    if (native) {
      const home = mkdtempSync(join(tmpdir(), "workbench-cli-version-"));
      try {
        const version = execFileSync(binary, ["--version"], {
          encoding: "utf8",
          timeout: 10000,
          env: {
            ...process.env,
            HOME: home,
            USERPROFILE: home,
            CODEX_HOME: home,
            CLAUDE_CONFIG_DIR: join(home, "claude"),
            TMPDIR: home,
            TEMP: home,
            TMP: home,
            AGY_CLI_DISABLE_AUTO_UPDATE: "true",
            DISABLE_AUTOUPDATER: "1",
            DISABLE_UPDATES: "1",
          },
        });
        if (!version.includes(entry.version))
          throw new Error(`Unexpected ${c.id} binary version`);
        if (c.id === "codex")
          await codexCodeModeSmoke(
            join(destination, "bin", "codex-code-mode-host" + extension),
          );
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    } else if (readFileSync(binary).subarray(0, 2).toString() !== "MZ")
      throw new Error(`Invalid Windows executable: ${c.id}`);
    manifest.clients[c.id] = {
      path: `engine-clients/${c.id}/${entry.version}/${target}/bin/${c.binary}${extension}`,
      version: entry.version,
      sha256: await hash(binary),
      archiveSha256: entry.archiveSha256,
      releaseUrl: entry.releaseUrl,
      bytes: statSync(binary).size,
      runtimeVerification: native ? "passed" : "requires-target-host",
    };
    console.log(
      `Prepared ${c.id} ${entry.version} (${target}; native execution ${native ? "verified" : "pending target host"})`,
    );
  }
  mkdirSync(runtime, { recursive: true });
  writeFileSync(
    join(runtime, "engine-clients.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  return { runtime, manifest };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await prepareEngineClients({
    refresh:
      process.argv
        .find((a) => a.startsWith("--refresh="))
        ?.slice(10)
        .split(",") ?? process.argv.includes("--refresh"),
    target: process.argv.find((a) => a.startsWith("--target="))?.slice(9),
  });
