/**
 * Antigravity lifecycle hook for `program-resume`.
 * Writes an OSC 7577 report to `/dev/tty` once per conversation when a resume token is present.
 */
import { mkdirSync, openSync, readFileSync, writeFileSync, closeSync, writeSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { hookCwd } from "@agents/agy/hooks-core.ts";
import { readHookStdin, writeHookStdout } from "@agents/agy/stdio.ts";
import { AGY_ARGV_ENV, AGY_TOKEN_ENV, buildAgyResumeArgv, parseStatedArgv } from "../lib/agy.ts";
import { sequence, TOKEN_ENV, unreportable } from "../lib/report.ts";

function statePath(artifactDir: string | undefined): string | null {
  return artifactDir ? join(artifactDir, "scratch", ".program-resume.json") : null;
}

function alreadyReported(file: string | null, conversationId: string): boolean {
  if (!file) return false;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { conversationId?: string };
    return parsed.conversationId === conversationId;
  } catch {
    return false;
  }
}

function markReported(file: string | null, conversationId: string): void {
  if (!file) return;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ conversationId }));
  } catch {
    // Best effort only.
  }
}

function findAgyAncestor(): { pid: number; argv: string[] } {
  if (process.platform === "linux") {
    let pid = process.ppid;
    for (let depth = 0; depth < 16 && pid > 1; depth++) {
      try {
        const rawCmd = readFileSync(`/proc/${pid}/cmdline`, "utf8");
        const argv = rawCmd.split("\0").filter(Boolean);
        const exe = argv[0] ? basename(argv[0]) : "";
        if (exe === "agy" || exe === "antigravity") {
          return { pid, argv };
        }
        const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
        const after = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        const ppid = Number.parseInt(after[1] ?? "0", 10);
        if (!Number.isFinite(ppid) || ppid <= 1 || ppid === pid) break;
        pid = ppid;
      } catch {
        break;
      }
    }
  }
  return { pid: process.ppid || process.pid, argv: ["agy"] };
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

async function main(): Promise<void> {
  const input = await readHookStdin();
  if (!input) return writeHookStdout({});
  const event = input.hookEventName ?? "";
  if (event !== "SessionStart" && !(event === "PreInvocation" && input.invocationNum === 0)) {
    return writeHookStdout({});
  }
  if (process.env.TMUX || process.env.STY) return writeHookStdout({});
  const token = process.env[TOKEN_ENV] || process.env[AGY_TOKEN_ENV] || "";
  const conversationId = input.conversationId ?? "";
  if (!token || !conversationId) return writeHookStdout({});
  const file = statePath(input.artifactDirectoryPath);
  if (alreadyReported(file, conversationId)) return writeHookStdout({});

  const ancestor = findAgyAncestor();
  const baseArgv = parseStatedArgv(process.env[AGY_ARGV_ENV]) ?? ancestor.argv;
  const argv = buildAgyResumeArgv(baseArgv, conversationId);
  const cwd = hookCwd(input) || undefined;
  const command = cwd ? { argv, cwd } : { argv };
  if (unreportable(command)) return writeHookStdout({});

  const bytes = await sequence(
    { pid: ancestor.pid, time: Math.floor(Date.now() / 1000) },
    command,
    token,
  );
  if (writeTty(bytes)) markReported(file, conversationId);
  return writeHookStdout({});
}

main().catch(() => writeHookStdout({}));
