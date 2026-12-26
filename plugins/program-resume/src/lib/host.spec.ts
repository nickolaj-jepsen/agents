import { describe, expect, it } from "vitest";

import { launchOf, parseProbe, resumeDir } from "./host.ts";

/** `od -An -v -tx1` of a command line: sixteen bytes a row, each argument ended by a NUL. */
const od = (...argv: string[]) => {
  const bytes = [...Buffer.from(argv.map((a) => `${a}\0`).join(""), "utf8")];
  const rows: string[] = [];
  for (let i = 0; i < bytes.length; i += 16)
    rows.push(
      ` ${bytes
        .slice(i, i + 16)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ")}`,
    );
  return rows.join("\n");
};

describe("the probe's answer", () => {
  it("reads the pid and the arguments Linux keeps apart", () => {
    const out = `4242\nproc\n${od("/nix/store/x-claude/bin/claude", "--permission-mode", "plan", "two words", "", "日本語")}\n`;
    expect(parseProbe(out)).toEqual({
      pid: 4242,
      args: ["--permission-mode", "plan", "two words", "", "日本語"],
    });
  });

  it("reads a program started with nothing", () => {
    expect(parseProbe(`7\nproc\n${od("claude")}\n`)).toEqual({ pid: 7, args: [] });
  });

  it("cannot read back arguments that are not UTF-8, or a command line that is empty", () => {
    expect(parseProbe("7\nproc\n 63 00 ff fe 00\n")).toEqual({
      pid: 7,
      args: { unknown: "an argument Claude Code was started with is not valid UTF-8" },
    });
    // Valid UTF-8 containing a literal U+FFFD replacement character is not rejected.
    expect(parseProbe("7\nproc\n 63 00 ef bf bd 00\n")).toEqual({
      pid: 7,
      args: ["\ufffd"],
    });
    expect(parseProbe("7\nproc\n\n")).toEqual({
      pid: 7,
      args: { unknown: "the command line of Claude Code is empty" },
    });
  });

  it("takes one word from ps as a program started with nothing, and more as unknown", () => {
    expect(parseProbe("7\nps\n/opt/claude/bin/claude\n")).toEqual({ pid: 7, args: [] });
    expect(parseProbe("7\nps\nclaude --model opus\n")).toMatchObject({
      pid: 7,
      args: { unknown: expect.stringContaining("cannot be read back on this system") },
    });
    expect(parseProbe("7\nps\n\n")).toMatchObject({
      pid: 7,
      args: { unknown: expect.any(String) },
    });
  });

  it("is nothing when it is not the probe's", () => {
    expect(parseProbe("")).toBeUndefined();
    expect(parseProbe("sh: od: not found\n")).toBeUndefined();
    expect(parseProbe("0\nproc\n63 00\n")).toBeUndefined();
    expect(parseProbe("7\nproc\n zz 00\n")).toBeUndefined();
    expect(parseProbe("7\nproc\n 63zz 00\n")).toBeUndefined();
    expect(parseProbe("7\nproc\n 0x63 00\n")).toBeUndefined();
    expect(parseProbe("7\nproc\n 6 00\n")).toBeUndefined();
    // Non-NUL-terminated proc cmdline (truncated od output).
    expect(parseProbe("7\nproc\n 63 6c 61 75 64 65\n")).toBeUndefined();
    expect(parseProbe("7\nproc\n 63 00 2d 64\n")).toBeUndefined();
    expect(parseProbe("7\nelse\n")).toBeUndefined();
  });
});

describe("the command Claude Code was started with", () => {
  const host = { pid: 7, args: ["--settings", "/state/injected.json", "--model", "opus"] };

  it("is `claude` and the process's own arguments when nothing states it", () => {
    expect(launchOf({}, host)).toEqual({
      launch: ["claude", "--settings", "/state/injected.json", "--model", "opus"],
    });
  });

  it("is the launcher's statement when there is one: its name, and what was typed", () => {
    expect(
      launchOf(
        { argv: '["claude-work","--model","opus"]', configDir: "/home/u/.claude-work" },
        host,
      ),
    ).toEqual({ launch: ["claude-work", "--model", "opus"] });
  });

  it("refuses a statement that is not a JSON array of strings", () => {
    for (const argv of ["claude-work", "[]", '["claude", 3]', '{"0":"claude"}'])
      expect(launchOf({ argv }, host)).toEqual({
        refused: "`CLAUDE_PROGRAM_RESUME_ARGV` is not a JSON array of strings",
      });
  });

  it("refuses another config folder that no launcher accounts for", () => {
    expect(launchOf({ configDir: "/home/u/.claude-work" }, host)).toEqual({
      refused:
        "`CLAUDE_CONFIG_DIR` is set, and no launcher states the command in `CLAUDE_PROGRAM_RESUME_ARGV`",
    });
    // An empty variable is an unset one.
    expect(launchOf({ argv: "", configDir: "" }, host)).toHaveProperty("launch");
  });

  it("refuses when the arguments could not be read back", () => {
    expect(launchOf({}, { pid: 7, args: { unknown: "why" } })).toEqual({ refused: "why" });
  });
});

describe("the directory to resume in", () => {
  const filed = (dir: string) =>
    `/home/u/.claude/projects/${dir.replace(/[^A-Za-z0-9]/g, "-")}/6f1c.jsonl`;

  it("is where the session started, when that is where it is filed", () => {
    expect(
      resumeDir(
        { cwd: "/home/u/src/app", transcript: filed("/home/u/src/app") },
        "/home/u/src/app",
      ),
    ).toBe("/home/u/src/app");
  });

  it("is where Claude Code was started, for a session that moved into a worktree", () => {
    expect(
      resumeDir(
        { cwd: "/home/u/worktrees/app/feature", transcript: filed("/home/u/src/app") },
        "/home/u/src/app",
      ),
    ).toBe("/home/u/src/app");
  });

  it("is the session's own directory, for one resumed from another project", () => {
    expect(
      resumeDir(
        { cwd: "/home/u/src/other", transcript: filed("/home/u/src/other") },
        "/home/u/src/app",
      ),
    ).toBe("/home/u/src/other");
  });

  it("is the session's directory when the transcript says nothing", () => {
    expect(resumeDir({ cwd: "/home/u/src/app" }, "/home/u/elsewhere")).toBe("/home/u/src/app");
    expect(
      resumeDir({ cwd: "/home/u/src/app", transcript: "/somewhere/odd/6f1c.jsonl" }, "/home/u/x"),
    ).toBe("/home/u/src/app");
  });
});
