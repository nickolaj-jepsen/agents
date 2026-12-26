import { describe as group, expect, it } from "vitest";

import { describe, sameCommand, want, type Process, type Session } from "./plan.ts";

const ID = "6f1c2a9e-3b4d-4c5e-8f70-112233445566";
const DIR = "/home/u/src/app";
const here: Process = { launch: { launch: ["claude"] }, startDir: DIR };
const session: Session = {
  id: ID,
  cwd: DIR,
  transcript: "/home/u/.claude/projects/-home-u-src-app/6f1c.jsonl",
  hasMessages: true,
};

group("what the terminal should hold", () => {
  it("is the resume command, in the directory the session is filed under", () => {
    expect(want(here, session)).toEqual({
      command: { argv: ["claude", "--resume", ID], cwd: DIR },
    });
  });

  it("carries the flags a launcher says were typed", () => {
    const launch = { launch: ["claude-work", "--permission-mode", "plan", "explain this"] };
    expect(want({ ...here, launch }, session)).toEqual({
      command: { argv: ["claude-work", "--resume", ID, "--permission-mode", "plan"], cwd: DIR },
    });
  });

  it("is nothing while the session holds no message, or is not known", () => {
    expect(want(here, { ...session, hasMessages: false })).toEqual({
      nothing: "the session has no messages yet",
    });
    expect(want(here, undefined)).toEqual({ nothing: "the session is not known yet" });
  });

  it("is nothing from a process that never reports, whatever the session", () => {
    expect(
      want({ ...here, silent: "this is not an interactive terminal session" }, session),
    ).toEqual({ nothing: "this is not an interactive terminal session" });
  });

  it("is nothing when the launch is not known, or holds a flag that is not", () => {
    expect(want({ ...here, launch: { refused: "why" } }, session)).toEqual({ nothing: "why" });
    expect(want({ ...here, launch: { launch: ["claude", "--frobnicate"] } }, session)).toEqual({
      nothing: "what `--frobnicate` takes is not known to this plugin",
    });
  });

  it("resumes a session that moved into a worktree from where it is filed", () => {
    const moved = { ...session, cwd: "/home/u/worktrees/app/feature" };
    const launch = { launch: ["claude", "--add-dir", "../lib"] };
    expect(want({ ...here, launch }, moved)).toEqual({
      command: { argv: ["claude", "--resume", ID, "--add-dir", "../lib"], cwd: DIR },
    });
  });

  it("resumes another project's session there, unless flags were typed here", () => {
    const other = {
      ...session,
      cwd: "/home/u/src/other",
      transcript: "/home/u/.claude/projects/-home-u-src-other/6f1c.jsonl",
    };
    expect(want(here, other)).toEqual({
      command: { argv: ["claude", "--resume", ID], cwd: "/home/u/src/other" },
    });
    expect(want({ ...here, launch: { launch: ["claude", "--add-dir", "../lib"] } }, other)).toEqual(
      {
        nothing:
          "the session belongs to /home/u/src/other, and the flags Claude Code was started with were typed in /home/u/src/app",
      },
    );
  });

  it("is nothing when the protocol cannot carry the command", () => {
    expect(want({ ...here, launch: { launch: ["./claude"] } }, session)).toEqual({
      nothing: "`./claude` is neither a command name nor an absolute path",
    });
    const long = { launch: ["claude", "--append-system-prompt", "x".repeat(3000)] };
    expect(want({ ...here, launch: long }, session)).toEqual({
      nothing: "the command is longer than every terminal has to accept",
    });
  });
});

group("what /program-resume prints", () => {
  it("shows the command and where it runs, each as typed", () => {
    expect(
      describe({
        sent: { argv: ["claude", "--resume", ID, "--allowedTools", "Bash(git *)"], cwd: DIR },
      }),
    ).toBe(
      `The terminal was told how to bring this session back.\n  \`claude --resume ${ID} --allowedTools 'Bash(git *)'\`\n  in \`${DIR}\``,
    );
  });

  it("fences a command that holds a backtick", () => {
    expect(describe({ sent: { argv: ["claude", "a`b"] } })).toBe(
      "The terminal was told how to bring this session back.\n  ``claude 'a`b'``",
    );
  });

  it("says why nothing is reported", () => {
    expect(describe({ sent: null, nothing: "the session has no messages yet" })).toBe(
      "Nothing is reported, because the session has no messages yet.",
    );
  });

  it("says a write failed, before anything else", () => {
    expect(describe({ sent: null, nothing: "x", failed: "sh: /dev/tty: No such device" })).toBe(
      "The report could not be written: sh: /dev/tty: No such device",
    );
  });
});

group("two commands", () => {
  it("are the same when their words and directory are", () => {
    const a = { argv: ["claude", "--resume", ID], cwd: DIR };
    expect(sameCommand(a, { argv: ["claude", "--resume", ID], cwd: DIR })).toBe(true);
    // Property order does not affect equality.
    expect(sameCommand(a, { cwd: DIR, argv: ["claude", "--resume", ID] })).toBe(true);
    expect(sameCommand({ argv: ["claude"] }, { argv: ["claude"], cwd: undefined })).toBe(true);
    expect(sameCommand(a, { argv: ["claude", "--resume", ID], cwd: "/else" })).toBe(false);
    expect(sameCommand(a, { argv: ["claude", "--resume"], cwd: DIR })).toBe(false);
    expect(sameCommand(a, { argv: ["claude", "--resume", "other"], cwd: DIR })).toBe(false);
    expect(sameCommand(a, null)).toBe(false);
    expect(sameCommand(null, a)).toBe(false);
    expect(sameCommand(null, null)).toBe(true);
  });
});
