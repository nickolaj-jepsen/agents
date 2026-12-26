/**
 * Antigravity lifecycle hook for `program-resume`.
 * Writes an OSC 7577 report to `/dev/tty` once per conversation when a resume token is present.
 */
import { execFileSync } from "node:child_process";
import { closeSync, openSync, readFileSync, realpathSync, writeSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hookCwd, type HookInput } from "@agents/agy/hooks-core.ts";
import {
  readHookStdin,
  readScratchJson,
  runHook,
  writeHookStdout,
  writeScratchJson,
} from "@agents/agy/stdio.ts";
import {
  AGY_ARGV_ENV,
  AGY_TOKEN_ENV,
  buildAgyResumeArgv,
  parseMacPsLine,
  parseProcCmdline,
  parseProcStatPpid,
  parseStatedArgv,
} from "../lib/agy.ts";
import { sequence, TOKEN_ENV, unreportable } from "../lib/report.ts";

const STATE_FILE = ".program-resume.json";
const MAX_ANCESTOR_DEPTH = 16;

export type Ancestor = {
  pid: number;
  /** `null` when the ancestor was found on macOS with space-joined flags that cannot be split safely. */
  argv: string[] | null;
};

export type AncestorDeps = {
  platform: NodeJS.Platform;
  pid: number;
  ppid: number;
  readFile: (path: string) => string;
  execPs: (pid: number) => string;
};

export type HookDeps = {
  env: Record<string, string | undefined>;
  now: () => number;
  findAncestor: () => Ancestor;
  readState: (
    artifactDir: string | undefined,
    fileName: string,
  ) => { conversationId?: string } | null;
  writeState: (
    artifactDir: string | undefined,
    fileName: string,
    data: { conversationId: string },
  ) => void;
  writeTty: (bytes: string) => boolean;
};

const isAgyExe = (name: string): boolean => name === "agy" || name === "antigravity";

export function findAgyAncestor(overrides: Partial<AncestorDeps> = {}): Ancestor {
  const platform = overrides.platform ?? process.platform;
  const selfPid = overrides.pid ?? process.pid;
  const startPpid = overrides.ppid ?? process.ppid;
  const readFile = overrides.readFile ?? ((path: string) => readFileSync(path, "utf8"));
  const execPs =
    overrides.execPs ??
    ((pid: number) =>
      execFileSync("ps", ["-o", "ppid=,args=", "-p", String(pid)], {
        encoding: "utf8",
        timeout: 1000,
      }));

  if (platform === "linux") {
    let pid = startPpid;
    const seen = new Set<number>();
    for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && pid > 1 && !seen.has(pid); depth++) {
      seen.add(pid);
      try {
        const argv = parseProcCmdline(readFile(`/proc/${pid}/cmdline`));
        const exe = argv[0] ? basename(argv[0]) : "";
        if (isAgyExe(exe)) return { pid, argv };
        const ppid = parseProcStatPpid(readFile(`/proc/${pid}/stat`));
        if (ppid === null || ppid <= 1 || ppid === pid) break;
        pid = ppid;
      } catch {
        break;
      }
    }
  } else if (platform === "darwin") {
    let pid = startPpid;
    const seen = new Set<number>();
    for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && pid > 1 && !seen.has(pid); depth++) {
      seen.add(pid);
      try {
        const parsed = parseMacPsLine(execPs(pid));
        if (!parsed) break;
        if (isAgyExe(basename(parsed.program))) {
          // `ps` joins argv with spaces: single-word output is the program alone; multi-word output
          // cannot be split without corrupting paths/values, so require `AGY_PROGRAM_RESUME_ARGV`.
          return { pid, argv: parsed.hasArgs ? null : [parsed.program] };
        }
        if (parsed.ppid <= 1 || parsed.ppid === pid) break;
        pid = parsed.ppid;
      } catch {
        break;
      }
    }
  }
  return { pid: startPpid || selfPid, argv: ["agy"] };
}

function writeTty(bytes: string): boolean {
  let fd: number | undefined;
  try {
    fd = openSync("/dev/tty", "w");
    writeSync(fd, bytes);
    return true;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Ignore close errors.
      }
    }
  }
}

export async function handleHook(
  input: HookInput | null,
  overrides: Partial<HookDeps> = {},
): Promise<boolean> {
  if (!input) return false;
  const event = input.hookEventName ?? "";
  if (event !== "SessionStart" && !(event === "PreInvocation" && input.invocationNum === 0)) {
    return false;
  }
  const env = overrides.env ?? process.env;
  if (env.TMUX || env.STY) return false;
  const token = env[TOKEN_ENV] || env[AGY_TOKEN_ENV] || "";
  const conversationId = input.conversationId ?? "";
  if (!token || !conversationId) return false;

  const readState = overrides.readState ?? readScratchJson<{ conversationId?: string }>;
  const writeState = overrides.writeState ?? writeScratchJson;
  const artifactDir = input.artifactDirectoryPath;
  if (readState(artifactDir, STATE_FILE)?.conversationId === conversationId) return false;

  const findAncestor = overrides.findAncestor ?? (() => findAgyAncestor());
  const ancestor = findAncestor();
  const rawStated = env[AGY_ARGV_ENV];
  let baseArgv: string[] | null;
  if (rawStated) {
    baseArgv = parseStatedArgv(rawStated);
    if (!baseArgv) return false;
  } else {
    baseArgv = ancestor.argv;
  }
  if (!baseArgv) return false;

  const argv = buildAgyResumeArgv(baseArgv, conversationId);
  if (!argv) return false;
  const cwd = hookCwd(input) || undefined;
  const command = cwd ? { argv, cwd } : { argv };
  if (unreportable(command)) return false;

  const now = overrides.now ?? Date.now;
  const bytes = await sequence(
    { pid: ancestor.pid, time: Math.floor(now() / 1000) },
    command,
    token,
  );
  const write = overrides.writeTty ?? writeTty;
  if (!write(bytes)) return false;
  writeState(artifactDir, STATE_FILE, { conversationId });
  return true;
}

async function main(): Promise<void> {
  const input = await readHookStdin();
  await handleHook(input);
  return writeHookStdout({});
}

function isEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(entry) === resolve(fileURLToPath(import.meta.url));
  }
}

if (isEntrypoint()) runHook(main);
