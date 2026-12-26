import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AGY_ARGV_ENV, AGY_TOKEN_ENV } from "../lib/agy.ts";
import { TOKEN_ENV } from "../lib/report.ts";
import { findAgyAncestor, handleHook } from "./hook.ts";

const TOKEN = "dummy-token-replace-me";
const CONV = "conv-1234-5678";
const CWD = "/home/user/project";
const NOW_MS = 1_795_543_200_000;

function parseReport(bytes: string, token = TOKEN) {
  const framed = /^\x1b\]7577;(.*):mac=([0-9a-f]{64})\x1b\\$/.exec(bytes);
  expect(framed).not.toBeNull();
  const [, body = "", mac] = framed!;
  const expectedMac = createHash("sha256").update(`${body}:${token}`).digest("hex");
  expect(mac).toBe(expectedMac);
  const fields = Object.fromEntries(
    body.split(":").map((pair) => {
      const at = pair.indexOf("=");
      return [pair.slice(0, at), pair.slice(at + 1)];
    }),
  );
  return {
    pid: Number(fields.pid),
    time: Number(fields.time),
    argv: fields.argv?.split(",").map((part) => Buffer.from(part, "base64").toString("utf8")),
    cwd: fields.cwd ? Buffer.from(fields.cwd, "base64").toString("utf8") : undefined,
  };
}

describe("findAgyAncestor", () => {
  it("walks Linux /proc ancestors and preserves empty-string argv entries", () => {
    const proc: Record<string, string> = {
      "/proc/300/cmdline": "/bin/sh\0-c\0node hook.mjs\0",
      "/proc/300/stat": "300 (sh) S 200 200 200",
      "/proc/200/cmdline": "/usr/local/bin/agy\0--model\0pro\0--settings\0\0",
      "/proc/200/stat": "200 (agy) S 100 100 100",
    };
    const found = findAgyAncestor({
      platform: "linux",
      pid: 400,
      ppid: 300,
      readFile: (path) => {
        const value = proc[path];
        if (value === undefined) throw new Error(`ENOENT: ${path}`);
        return value;
      },
    });
    expect(found).toEqual({
      pid: 200,
      argv: ["/usr/local/bin/agy", "--model", "pro", "--settings", ""],
    });
  });

  it("stops safely on malformed /proc/<pid>/stat, parent loops, and depth limit on Linux", () => {
    const malformed = findAgyAncestor({
      platform: "linux",
      pid: 400,
      ppid: 300,
      readFile: (path) =>
        path.endsWith("/cmdline") ? "/bin/sh\0" : "300 broken-stat-without-closing-paren",
    });
    expect(malformed).toEqual({ pid: 300, argv: ["agy"] });

    // Multi-node parent cycle: 300 -> 200 -> 300.
    let reads = 0;
    const cycle = findAgyAncestor({
      platform: "linux",
      pid: 400,
      ppid: 300,
      readFile: (path) => {
        reads++;
        if (path === "/proc/300/cmdline") return "/bin/sh\0";
        if (path === "/proc/300/stat") return "300 (sh) S 200 200";
        if (path === "/proc/200/cmdline") return "/bin/bash\0";
        if (path === "/proc/200/stat") return "200 (bash) S 300 300";
        throw new Error(`unexpected: ${path}`);
      },
    });
    expect(cycle).toEqual({ pid: 300, argv: ["agy"] });
    expect(reads).toBe(4);

    // Chain deeper than 16 stops at depth limit.
    let steps = 0;
    const deep = findAgyAncestor({
      platform: "linux",
      pid: 999,
      ppid: 100,
      readFile: (path) => {
        if (path.endsWith("/cmdline")) {
          steps++;
          return "/bin/sh\0";
        }
        const m = /\/proc\/(\d+)\/stat$/.exec(path);
        const cur = Number(m?.[1] ?? 2);
        return `${cur} (sh) S ${cur + 1} 1`;
      },
    });
    expect(deep).toEqual({ pid: 100, argv: ["agy"] });
    expect(steps).toBe(16);
  });

  it("walks macOS ancestors via ps without splitting multi-word args into bogus flags", () => {
    const singleWord = findAgyAncestor({
      platform: "darwin",
      pid: 400,
      ppid: 300,
      execPs: (pid) => {
        if (pid === 300) return "200 /bin/zsh -c node hook.mjs\n";
        if (pid === 200) return "100 /opt/homebrew/bin/agy\n";
        throw new Error(`unexpected pid ${pid}`);
      },
    });
    expect(singleWord).toEqual({ pid: 200, argv: ["/opt/homebrew/bin/agy"] });

    // Multi-word args on macOS return argv: null so flags are never guessed by space-splitting.
    const multiWord = findAgyAncestor({
      platform: "darwin",
      pid: 400,
      ppid: 300,
      execPs: (pid) => {
        if (pid === 300) return "200 /bin/zsh -c wrapper\n";
        if (pid === 200) return "100 /opt/homebrew/bin/antigravity --model pro -i hello world\n";
        throw new Error(`unexpected pid ${pid}`);
      },
    });
    expect(multiWord).toEqual({ pid: 200, argv: null });
  });

  it("stops safely on macOS parent loops and ps failures", () => {
    let calls = 0;
    const loop = findAgyAncestor({
      platform: "darwin",
      pid: 400,
      ppid: 300,
      execPs: (pid) => {
        calls++;
        if (pid === 300) return "200 /bin/zsh\n";
        if (pid === 200) return "300 /bin/sh\n";
        throw new Error(`unexpected pid ${pid}`);
      },
    });
    expect(loop).toEqual({ pid: 300, argv: ["agy"] });
    expect(calls).toBe(2);

    const errored = findAgyAncestor({
      platform: "darwin",
      pid: 400,
      ppid: 300,
      execPs: () => {
        throw new Error("ps failed");
      },
    });
    expect(errored).toEqual({ pid: 300, argv: ["agy"] });
  });
});

describe("handleHook", () => {
  const baseInput = {
    hookEventName: "SessionStart",
    conversationId: CONV,
    cwd: CWD,
    artifactDirectoryPath: "/tmp/artifacts",
  };

  it("writes a signed OSC 7577 sequence on SessionStart and persists dedup state", async () => {
    const written: string[] = [];
    const saved = vi.fn();
    const ok = await handleHook(baseInput, {
      env: { [TOKEN_ENV]: TOKEN },
      now: () => NOW_MS,
      findAncestor: () => ({ pid: 777, argv: ["agy", "--model", "pro", "-c"] }),
      readState: () => null,
      writeState: saved,
      writeTty: (bytes) => {
        written.push(bytes);
        return true;
      },
    });

    expect(ok).toBe(true);
    expect(written).toHaveLength(1);
    expect(parseReport(written[0]!)).toEqual({
      pid: 777,
      time: 1795543200,
      argv: ["agy", "--resume", CONV, "--model", "pro"],
      cwd: CWD,
    });
    expect(saved).toHaveBeenCalledWith("/tmp/artifacts", ".program-resume.json", {
      conversationId: CONV,
    });
  });

  it("accepts PreInvocation when invocationNum === 0 and ignores other events", async () => {
    const writeTty = vi.fn(() => true);
    const deps = {
      env: { [AGY_TOKEN_ENV]: TOKEN },
      now: () => NOW_MS,
      findAncestor: () => ({ pid: 55, argv: ["agy"] }),
      readState: () => null,
      writeState: vi.fn(),
      writeTty,
    };

    expect(await handleHook(null, deps)).toBe(false);
    expect(await handleHook({ ...baseInput, hookEventName: "Stop" }, deps)).toBe(false);
    expect(
      await handleHook({ ...baseInput, hookEventName: "PreInvocation", invocationNum: 1 }, deps),
    ).toBe(false);
    expect(writeTty).not.toHaveBeenCalled();

    expect(
      await handleHook({ ...baseInput, hookEventName: "PreInvocation", invocationNum: 0 }, deps),
    ).toBe(true);
    expect(writeTty).toHaveBeenCalledTimes(1);
  });

  it("deduplicates reports for the same conversation and skips inside tmux/screen", async () => {
    const writeTty = vi.fn(() => true);
    expect(
      await handleHook(baseInput, {
        env: { [TOKEN_ENV]: TOKEN },
        findAncestor: () => ({ pid: 55, argv: ["agy"] }),
        readState: () => ({ conversationId: CONV }),
        writeState: vi.fn(),
        writeTty,
      }),
    ).toBe(false);

    for (const mux of [{ TMUX: "/tmp/tmux" }, { STY: "1234.pts" }]) {
      expect(
        await handleHook(baseInput, {
          env: { [TOKEN_ENV]: TOKEN, ...mux },
          findAncestor: () => ({ pid: 55, argv: ["agy"] }),
          readState: () => null,
          writeState: vi.fn(),
          writeTty,
        }),
      ).toBe(false);
    }
    expect(writeTty).not.toHaveBeenCalled();
  });

  it("refuses malformed AGY_PROGRAM_RESUME_ARGV instead of falling back to ancestor argv", async () => {
    const writeTty = vi.fn(() => true);
    for (const bad of ["not json", "[]", '["agy", 1]', "   "]) {
      expect(
        await handleHook(baseInput, {
          env: { [TOKEN_ENV]: TOKEN, [AGY_ARGV_ENV]: bad },
          findAncestor: () => ({ pid: 55, argv: ["agy"] }),
          readState: () => null,
          writeState: vi.fn(),
          writeTty,
        }),
      ).toBe(false);
    }
    expect(writeTty).not.toHaveBeenCalled();
  });

  it("refuses macOS multi-word ancestor without AGY_PROGRAM_RESUME_ARGV, but reports when stated", async () => {
    const written: string[] = [];
    const noOverride = await handleHook(baseInput, {
      env: { [TOKEN_ENV]: TOKEN },
      now: () => NOW_MS,
      findAncestor: () => ({ pid: 200, argv: null }),
      readState: () => null,
      writeState: vi.fn(),
      writeTty: (b) => {
        written.push(b);
        return true;
      },
    });
    expect(noOverride).toBe(false);
    expect(written).toEqual([]);

    const withOverride = await handleHook(baseInput, {
      env: { [TOKEN_ENV]: TOKEN, [AGY_ARGV_ENV]: '["agy-work","--model","pro"]' },
      now: () => NOW_MS,
      findAncestor: () => ({ pid: 200, argv: null }),
      readState: () => null,
      writeState: vi.fn(),
      writeTty: (b) => {
        written.push(b);
        return true;
      },
    });
    expect(withOverride).toBe(true);
    expect(parseReport(written[0]!)).toEqual({
      pid: 200,
      time: 1795543200,
      argv: ["agy-work", "--resume", CONV, "--model", "pro"],
      cwd: CWD,
    });
  });

  it("refuses non-interactive launches and does not persist state when TTY write fails", async () => {
    const saved = vi.fn();
    const writeTty = vi.fn(() => true);
    expect(
      await handleHook(baseInput, {
        env: { [TOKEN_ENV]: TOKEN },
        findAncestor: () => ({ pid: 55, argv: ["agy", "-p", "one-shot"] }),
        readState: () => null,
        writeState: saved,
        writeTty,
      }),
    ).toBe(false);
    expect(writeTty).not.toHaveBeenCalled();
    expect(saved).not.toHaveBeenCalled();

    const failedWrite = await handleHook(baseInput, {
      env: { [TOKEN_ENV]: TOKEN },
      now: () => NOW_MS,
      findAncestor: () => ({ pid: 55, argv: ["agy"] }),
      readState: () => null,
      writeState: saved,
      writeTty: () => false,
    });
    expect(failedWrite).toBe(false);
    expect(saved).not.toHaveBeenCalled();
  });
});
