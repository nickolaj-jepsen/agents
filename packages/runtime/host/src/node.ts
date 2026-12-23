/**
 * The host on Node, for a pi half: its own processes and files. A version is the file's SHA-256
 * up to `HASHED_MAX` bytes, so a rewrite of as many bytes within one tick of the clock is still a
 * change; past that, its device, inode, size and nanosecond times.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  ABSENT,
  type Condition,
  type Host,
  type Listed,
  type Ran,
  type RunOptions,
  type Version,
} from "./contract.ts";

/**
 * Most a program may print on each stream before it is stopped: the largest any pi caller allowed
 * before the host (the footer's `git status --porcelain` of a big dirty tree), not what the engine keeps.
 */
const MAX_OUTPUT = 32 * 1024 * 1024;
/** The largest file whose version is its content's hash: as much as the engine reads at once. */
export const HASHED_MAX = 4 * 1024 * 1024;

const isMissing = (error: unknown) =>
  ["ENOENT", "ENOTDIR"].includes((error as { code?: unknown })?.code as string);

const hashOf = (bytes: Buffer): Version =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** What a file stands at now: `ABSENT` when there is none. Reads a file up to `HASHED_MAX` whole. */
async function versionAt(path: string): Promise<Version> {
  const at = await stat(path, { bigint: true }).catch((error: unknown) => {
    if (isMissing(error)) return undefined;
    throw error;
  });
  if (!at) return ABSENT;
  if (at.isFile() && at.size <= BigInt(HASHED_MAX)) return hashOf(await readFile(path));
  return `meta:${at.dev}:${at.ino}:${at.size}:${at.mtimeNs}:${at.ctimeNs}`;
}

function runIn(env: NodeJS.ProcessEnv) {
  return (argv: readonly string[], o: RunOptions = {}): Promise<Ran | undefined> =>
    new Promise((resolve) => {
      const [command, ...args] = argv;
      if (!command) return resolve(undefined);
      try {
        const child = execFile(
          command,
          args,
          {
            cwd: o.cwd,
            env,
            timeout: o.timeoutMs ?? 30_000,
            // A program that ignores SIGTERM is still over when its time is.
            killSignal: "SIGKILL",
            encoding: "utf8",
            maxBuffer: MAX_OUTPUT,
          },
          (error, stdout, stderr) => {
            if (!error) return resolve({ exitCode: 0, stdout, stderr });
            // A number is the status it exited with; a name (ENOENT, too much output) or a
            // signal (the timeout's) is no run to its end.
            if (typeof error.code !== "number") return resolve(undefined);
            resolve({ exitCode: error.code, stdout, stderr });
          },
        );
        // Closed either way: a program that reads its input is not left waiting on pi's.
        child.stdin?.on("error", () => undefined);
        child.stdin?.end(o.stdin ?? "");
      } catch {
        resolve(undefined);
      }
    });
}

async function readAt(path: string, o?: Condition): Promise<string | undefined> {
  if (o?.version === undefined) return readFile(path, "utf8");
  const bytes = await readFile(path).catch((error: unknown) => {
    if (isMissing(error)) return undefined;
    throw error;
  });
  if (!bytes) return undefined;
  // The bytes read are the version's when their hash is it; a larger file is checked after.
  const read = bytes.length <= HASHED_MAX ? hashOf(bytes) : await versionAt(path);
  return read === o.version ? bytes.toString("utf8") : undefined;
}

async function writeAt(path: string, text: string, o?: Condition): Promise<boolean> {
  // A refused write leaves nothing behind, so the folders wait for the check. A refused `ABSENT`
  // write means the file exists, so its folder does too.
  if (o?.version !== undefined && o.version !== ABSENT && (await versionAt(path)) !== o.version) {
    return false;
  }
  await mkdir(dirname(path), { recursive: true });
  if (o?.version === ABSENT) {
    // Created only while absent, in one step.
    return writeFile(path, text, { flag: "wx" }).then(
      () => true,
      (error: unknown) => {
        if ((error as { code?: unknown })?.code === "EEXIST") return false;
        throw error;
      },
    );
  }
  await writeFile(path, text);
  return true;
}

async function removeAt(path: string, o?: Condition): Promise<boolean> {
  if (o?.version !== undefined && (await versionAt(path)) !== o.version) return false;
  // Not there is removed already, as docfix's old `rm` with `force` had it.
  await rm(path, { force: true });
  return true;
}

async function list(dir: string): Promise<Listed[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return Promise.all(
    entries.map(async (entry): Promise<Listed> => {
      if (entry.isDirectory()) return { name: entry.name, kind: "dir", size: 0, mtimeMs: 0 };
      if (!entry.isFile()) return { name: entry.name, kind: "other", size: 0, mtimeMs: 0 };
      const at = await lstat(join(dir, entry.name)).catch(() => undefined);
      return { name: entry.name, kind: "file", size: at?.size ?? 0, mtimeMs: at?.mtimeMs ?? 0 };
    }),
  );
}

async function statAt(
  path: string,
  o?: { version?: boolean },
): Promise<Awaited<ReturnType<Host["stat"]>>> {
  const at = await stat(path).catch((error: unknown) => {
    if (isMissing(error)) return undefined;
    throw error;
  });
  if (!at) {
    // A link that leads nowhere is found by `lstat` and not by `stat`.
    const link = await lstat(path).catch(() => undefined);
    return link ? { kind: "other", size: 0 } : undefined;
  }
  const kind = at.isFile() ? "file" : at.isDirectory() ? "dir" : "other";
  const realPath = await realpath(path).catch(() => undefined);
  const version =
    kind === "file" && o?.version ? await versionAt(path).catch(() => undefined) : undefined;
  return {
    kind,
    size: at.size,
    ...(realPath ? { realPath } : {}),
    ...(version ? { version } : {}),
  };
}

/** The host over an environment: the session's own, or a test's. */
export function nodeHost(env: NodeJS.ProcessEnv = process.env): Host {
  return {
    run: runIn(env),
    read: readAt as Host["read"],
    write: writeAt,
    remove: removeAt,
    list,
    stat: statAt,
    env: async (name) => env[name],
    platform: async () =>
      process.platform === "darwin" ? "mac" : process.platform === "win32" ? "windows" : "linux",
  };
}
