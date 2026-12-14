import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  renameSync,
  readdirSync,
  copyFileSync,
  cpSync,
  chmodSync,
} from "node:fs";
import { join, dirname, basename } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { execFileSync } from "node:child_process";

type ClientLock = {
  version: string;
  url: string;
  archiveSha256: string;
  releaseUrl: string;
  asset: string;
};
type PrepareOptions = {
  id: string;
  binary: string;
  entry: ClientLock;
  runtimeRoot: string;
  target: string;
  signal: AbortSignal;
  verify?: (directory: string) => void;
};
export const clientLock = () =>
  JSON.parse(
    readFileSync(
      new URL("./engine-clients.lock.json", import.meta.url),
      "utf8",
    ),
  );
export function lockedClient(
  id: string,
  target = `${process.platform}-${process.arch}`,
): ClientLock {
  const entry = clientLock().targets[target]?.clients[id];
  if (!entry) throw Error(`引擎客户端不支持当前平台：${id} (${target})`);
  return entry;
}
export function managedClient(
  runtimeRoot: string,
  id: string,
  binary: string,
  target = `${process.platform}-${process.arch}`,
) {
  return join(
    runtimeRoot,
    "engine-clients",
    id,
    lockedClient(id, target).version,
    target,
    "bin",
    binary + (target.startsWith("win32-") ? ".exe" : ""),
  );
}
async function sha256(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
/** Exact, reviewed archives are installed atomically. A failed activation leaves the prior version intact. */
export async function prepareClient({
  id,
  binary,
  entry,
  runtimeRoot,
  target,
  signal,
  verify,
}: PrepareOptions) {
  signal.throwIfAborted();
  const destination = join(
      runtimeRoot,
      "engine-clients",
      id,
      entry.version,
      target,
    ),
    command = join(
      destination,
      "bin",
      binary + (target.startsWith("win32-") ? ".exe" : ""),
    ),
    receipt = join(destination, "SOURCE.json");
  if (existsSync(receipt)) {
    const saved = JSON.parse(readFileSync(receipt, "utf8"));
    if (saved.archiveSha256 !== entry.archiveSha256 || !existsSync(command))
      throw Error("引擎客户端安装不完整，请移除该版本后重试：" + destination);
    verify?.(destination);
    return command;
  }
  mkdirSync(dirname(destination), { recursive: true });
  const staging = mkdtempSync(join(dirname(destination), ".prepare-")),
    archive = join(staging, "archive"),
    unpack = join(staging, "unpack"),
    ready = join(staging, "ready");
  try {
    const response = await fetch(entry.url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]),
    });
    if (!response.ok || !response.body)
      throw Error(`引擎客户端下载安装失败：HTTP ${response.status}`);
    await pipeline(
      Readable.fromWeb(
        response.body as import("node:stream/web").ReadableStream,
      ),
      createWriteStream(archive),
      { signal },
    );
    if ((await sha256(archive)) !== entry.archiveSha256)
      throw Error("引擎客户端归档校验失败");
    signal.throwIfAborted();
    mkdirSync(unpack);
    const names = execFileSync("tar", ["-tf", archive], {
      encoding: "utf8",
      maxBuffer: 2000000,
    })
      .split("\n")
      .filter(Boolean);
    if (
      names.some(
        (name) =>
          name.startsWith("/") ||
          /^[a-z]:/i.test(name) ||
          name.split(/[\\/]/).includes(".."),
      )
    )
      throw Error("引擎客户端归档路径无效");
    execFileSync("tar", ["-xf", archive, "-C", unpack]);
    const files: string[] = [];
    function walk(directory: string) {
      for (const item of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, item.name);
        if (item.isDirectory()) walk(path);
        else if (item.isFile()) files.push(path);
      }
    }
    walk(unpack);
    const suffix = target.startsWith("win32-") ? ".exe" : "",
      candidates = files.filter((file) =>
        [
          binary + suffix,
          ...(id === "antigravity" ? ["antigravity" + suffix] : []),
        ].includes(basename(file)),
      );
    if (candidates.length !== 1) throw Error("引擎客户端归档入口不唯一：" + id);
    if (verify) {
      const packageRoot = dirname(dirname(candidates[0]!));
      verify(packageRoot);
      cpSync(packageRoot, ready, { recursive: true });
    } else {
      mkdirSync(join(ready, "bin"), { recursive: true });
      copyFileSync(candidates[0]!, join(ready, "bin", binary + suffix));
      chmodSync(join(ready, "bin", binary + suffix), 0o755);
    }
    writeFileSync(
      join(ready, "SOURCE.json"),
      JSON.stringify(entry, null, 2) + "\n",
    );
    signal.throwIfAborted();
    renameSync(ready, destination);
    return command;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
