/**
 * Antigravity lifecycle hook for `program-resume`.
 * Writes an OSC 7577 report to `/dev/tty` once per conversation when a resume token is present.
 */
import { execFileSync } from "node:child_process";
import { closeSync, openSync, readFileSync, writeSync } from "node:fs";
import { basename } from "node:path";
import { hookCwd } from "@agents/agy/hooks-core.ts";
import {
  readHookStdin,
  readScratchJson,
  runHook,
  writeHookStdout,
  writeScratchJson,
} from "@agents/agy/stdio.ts";
import { AGY_ARGV_ENV, AGY_TOKEN_ENV, buildAgyResumeArgv, parseStatedArgv } from "../lib/agy.ts";
import { sequence, TOKEN_ENV, unreportable } from "../lib/report.ts";

const STATE_FILE = ".program-resume.json";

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
  } else if (process.platform === "darwin") {
    let pid = process.ppid;
    for (let depth = 0; depth < 16 && pid > 1; depth++) {
      try {
        const line = execFileSync("ps", ["-o", "ppid=,args=", "-p", String(pid)], {
          encoding: "utf8",
          timeout: 1000,
        }).trim();
        const match = /^(\d+)\s+(.*)$/.exec(line);
        if (!match) break;
        const ppid = Number.parseInt(match[1]!, 10);
        const args = match[2]!.trim();
        const argv = args.split(/\s+/).filter(Boolean);
        const exe = argv[0] ? basename(argv[0]) : "";
        if (exe === "agy" || exe === "antigravity") {
          return { pid, argv };
        }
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
  const artifactDir = input.artifactDirectoryPath;
  if (
    readScratchJson<{ conversationId?: string }>(artifactDir, STATE_FILE)?.conversationId ===
    conversationId
  )
    return writeHookStdout({});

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
  if (writeTty(bytes)) writeScratchJson(artifactDir, STATE_FILE, { conversationId });
  return writeHookStdout({});
}

runHook(main);
