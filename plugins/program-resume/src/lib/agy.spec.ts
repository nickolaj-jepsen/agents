import { describe, expect, it } from "vitest";
import {
  buildAgyResumeArgv,
  parseMacPsLine,
  parseProcCmdline,
  parseProcStatPpid,
  parseStatedArgv,
} from "./agy.ts";

describe("program-resume agy helpers", () => {
  it("strips prior resume flags and appends --resume <id>", () => {
    expect(buildAgyResumeArgv(["agy", "--resume", "old-id", "--model", "pro"], "new-id")).toEqual([
      "agy",
      "--resume",
      "new-id",
      "--model",
      "pro",
    ]);
    expect(
      buildAgyResumeArgv(["/usr/bin/agy", "-r", "old", "--conversation=x"], "abc-123"),
    ).toEqual(["/usr/bin/agy", "--resume", "abc-123"]);
    expect(buildAgyResumeArgv(["agy", "-r=old-id", "--model", "pro"], "new-id")).toEqual([
      "agy",
      "--resume",
      "new-id",
      "--model",
      "pro",
    ]);
    expect(buildAgyResumeArgv(["agy", "-r", "--model", "pro"], "new-id")).toEqual([
      "agy",
      "--resume",
      "new-id",
      "--model",
      "pro",
    ]);
    expect(buildAgyResumeArgv([], "abc-123")).toEqual(["agy", "--resume", "abc-123"]);
  });

  it("strips -c/--continue and -i/--prompt-interactive with its argument", () => {
    expect(buildAgyResumeArgv(["agy", "-c", "--model", "pro"], "id-1")).toEqual([
      "agy",
      "--resume",
      "id-1",
      "--model",
      "pro",
    ]);
    expect(buildAgyResumeArgv(["agy", "--continue", "--sandbox"], "id-1")).toEqual([
      "agy",
      "--resume",
      "id-1",
      "--sandbox",
    ]);
    expect(buildAgyResumeArgv(["agy", "-i", "fix tests", "--model", "pro"], "id-1")).toEqual([
      "agy",
      "--resume",
      "id-1",
      "--model",
      "pro",
    ]);
    expect(
      buildAgyResumeArgv(["agy", "--prompt-interactive", "-starts-with-dash", "--sandbox"], "id-1"),
    ).toEqual(["agy", "--resume", "id-1", "--sandbox"]);
    expect(
      buildAgyResumeArgv(["agy", "-i=fix tests", "--prompt-interactive=again"], "id-1"),
    ).toEqual(["agy", "--resume", "id-1"]);
    expect(buildAgyResumeArgv(["agy", "-i"], "id-1")).toEqual(["agy", "--resume", "id-1"]);
  });

  it("refuses non-interactive -p, --print and --prompt flags", () => {
    expect(buildAgyResumeArgv(["agy", "-p", "hello"], "id-1")).toBeNull();
    expect(buildAgyResumeArgv(["agy", "-p=hello"], "id-1")).toBeNull();
    expect(buildAgyResumeArgv(["agy", "--print", "hello"], "id-1")).toBeNull();
    expect(buildAgyResumeArgv(["agy", "--print=hello"], "id-1")).toBeNull();
    expect(buildAgyResumeArgv(["agy", "--prompt", "hello"], "id-1")).toBeNull();
    expect(buildAgyResumeArgv(["agy", "--prompt=hello"], "id-1")).toBeNull();
  });

  it("stops flag parsing at --", () => {
    expect(
      buildAgyResumeArgv(["agy", "--model", "pro", "--", "-p", "-c", "-r=old"], "id-1"),
    ).toEqual(["agy", "--resume", "id-1", "--model", "pro", "--", "-p", "-c", "-r=old"]);
  });

  it("parses AGY_PROGRAM_RESUME_ARGV strictly", () => {
    expect(parseStatedArgv('["agy-wrap","--flag"]')).toEqual(["agy-wrap", "--flag"]);
    expect(parseStatedArgv("[]")).toBeNull();
    expect(parseStatedArgv('["agy", 1]')).toBeNull();
    expect(parseStatedArgv("not json")).toBeNull();
    expect(parseStatedArgv("   ")).toBeNull();
    expect(parseStatedArgv(undefined)).toBeNull();
  });

  it("parses Linux /proc/<pid>/cmdline while preserving empty-string arguments", () => {
    expect(parseProcCmdline("")).toEqual([]);
    expect(parseProcCmdline("/usr/bin/agy\0")).toEqual(["/usr/bin/agy"]);
    expect(parseProcCmdline("agy\0--flag\0\0--end\0")).toEqual(["agy", "--flag", "", "--end"]);
    expect(parseProcCmdline("agy\0--flag\0\0")).toEqual(["agy", "--flag", ""]);
    expect(parseProcCmdline("agy\0--no-trailing-nul")).toEqual(["agy", "--no-trailing-nul"]);
  });

  it("parses ppid from Linux /proc/<pid>/stat and rejects malformed input", () => {
    expect(parseProcStatPpid("42 (agy) S 10 42 42 0 -1")).toBe(10);
    // Process comm containing spaces and parentheses uses the last ')'.
    expect(parseProcStatPpid("42 (my (agy) proc) S 99 42 42")).toBe(99);
    expect(parseProcStatPpid("42 no-parens S 10 42")).toBeNull();
    expect(parseProcStatPpid("42 (agy) S")).toBeNull();
    expect(parseProcStatPpid("42 (agy) S abc")).toBeNull();
  });

  it("parses macOS ps output without splitting multi-word args", () => {
    expect(parseMacPsLine("  100 /opt/homebrew/bin/agy\n")).toEqual({
      ppid: 100,
      program: "/opt/homebrew/bin/agy",
      hasArgs: false,
    });
    expect(parseMacPsLine("100 /opt/homebrew/bin/agy --model pro\n")).toEqual({
      ppid: 100,
      program: "/opt/homebrew/bin/agy",
      hasArgs: true,
    });
    expect(parseMacPsLine("")).toBeNull();
    expect(parseMacPsLine("100   ")).toBeNull();
    expect(parseMacPsLine("not-a-pid agy")).toBeNull();
  });
});
