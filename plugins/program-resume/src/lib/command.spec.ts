import { describe, expect, it } from "vitest";

import { resumeCommand, shown } from "./command.ts";

const ID = "6f1c2a9e-3b4d-4c5e-8f70-112233445566";
const resume = (...words: string[]) => resumeCommand(["claude", ...words], ID);
const kept = (...words: string[]) => {
  const r = resume(...words);
  if ("refused" in r) throw new Error(r.refused);
  return r.argv.slice(3);
};

describe("the resume command", () => {
  it("is the program, the session and nothing else when nothing was typed", () => {
    expect(resume()).toEqual({ argv: ["claude", "--resume", ID], carried: 0 });
  });

  it("keeps the program's name as the launcher gave it", () => {
    expect(resumeCommand(["claude-work", "--bare"], ID)).toEqual({
      argv: ["claude-work", "--resume", ID, "--bare"],
      carried: 1,
    });
    expect(resumeCommand([], ID)).toHaveProperty("refused");
  });

  it("carries the flags as typed, in order", () => {
    expect(
      kept("--permission-mode", "plan", "--dangerously-skip-permissions", "--model=opus", "-d"),
    ).toEqual([
      "--permission-mode",
      "plan",
      "--dangerously-skip-permissions",
      "--model=opus",
      "-d",
    ]);
  });

  it("drops the prompt, wherever it stands", () => {
    expect(kept("fix the bug")).toEqual([]);
    expect(kept("--bare", "fix the bug", "--verbose")).toEqual(["--bare", "--verbose"]);
    expect(kept("--bare", "--", "--not-a-flag", "more")).toEqual(["--bare"]);
  });

  it("drops what chose the session, with its value", () => {
    expect(kept("-c")).toEqual([]);
    expect(kept("--continue", "--bare")).toEqual(["--bare"]);
    expect(kept("--resume", "older-session", "--bare")).toEqual(["--bare"]);
    expect(kept("-r", "--bare")).toEqual(["--bare"]);
    expect(kept("--resume=older", "--fork-session")).toEqual([]);
    expect(kept("--session-id", ID, "--bare")).toEqual(["--bare"]);
    expect(kept("-n", "my session", "--bare")).toEqual(["--bare"]);
    expect(kept("--from-pr", "123", "--bare")).toEqual(["--bare"]);
  });

  it("gives a flag that takes one word that word, even one that looks like a flag", () => {
    expect(kept("--append-system-prompt", "--be brief--", "then the prompt")).toEqual([
      "--append-system-prompt",
      "--be brief--",
    ]);
    expect(resume("--model")).toEqual({ refused: "`--model` has no value" });
  });

  it("gives a flag that may take a word the next one unless it is a flag", () => {
    expect(kept("--debug", "hooks,mcp", "--bare")).toEqual(["--debug", "hooks,mcp", "--bare"]);
    expect(kept("--debug", "--bare")).toEqual(["--debug", "--bare"]);
    expect(kept("--debug=hooks")).toEqual(["--debug=hooks"]);
  });

  it("gives a flag that takes several every word up to the next flag", () => {
    expect(kept("--add-dir", "../a", "../b", "--bare", "prompt")).toEqual([
      "--add-dir",
      "../a",
      "../b",
      "--bare",
    ]);
    expect(kept("--tools", "")).toEqual(["--tools", ""]);
    expect(kept("--allowedTools", "Bash(git *)", "Edit")).toEqual([
      "--allowedTools",
      "Bash(git *)",
      "Edit",
    ]);
    expect(resume("--add-dir", "--bare")).toEqual({ refused: "`--add-dir` has no value" });
  });

  it("refuses when a word could be a value or the prompt", () => {
    expect(resume("--add-dir=../a", "../b")).toHaveProperty("refused");
    expect(kept("--add-dir=../a", "--bare")).toEqual(["--add-dir=../a", "--bare"]);
  });

  it("refuses a flag it does not know, since what it takes cannot be known", () => {
    expect(resume("--frobnicate", "hard")).toEqual({
      refused: "what `--frobnicate` takes is not known to this plugin",
    });
    expect(resume("-cd")).toHaveProperty("refused");
    expect(resume("--bare=yes")).toEqual({ refused: "`--bare` was given a value" });
  });

  it("refuses a session started somewhere a resume cannot go back to", () => {
    for (const flag of [
      "--worktree",
      "-w",
      "--tmux",
      "--bg",
      "--cloud",
      "--teleport",
      "--file",
      "-p",
    ])
      expect(resume(flag)).toEqual({
        refused: `Claude Code was started with \`${flag}\`, which a resume cannot repeat`,
      });
    expect(resume("--worktree=feature")).toHaveProperty("refused");
    expect(resume("--file=file_abc:notes.txt")).toEqual({
      refused: "Claude Code was started with `--file`, which a resume cannot repeat",
    });
  });
});

describe("a command shown to a person", () => {
  it("quotes what a shell would split or expand", () => {
    expect(shown(["claude", "--resume", ID, "--permission-mode", "plan"])).toBe(
      `claude --resume ${ID} --permission-mode plan`,
    );
    expect(shown(["claude", "--allowedTools", "Bash(git *)", ""])).toBe(
      "claude --allowedTools 'Bash(git *)' ''",
    );
    expect(shown(["claude", "it's"])).toBe("claude 'it'\\''s'");
  });
});
