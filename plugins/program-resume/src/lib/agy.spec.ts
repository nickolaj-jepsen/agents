import { describe, expect, it } from "vitest";
import { buildAgyResumeArgv, parseStatedArgv } from "./agy.ts";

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
    expect(buildAgyResumeArgv([], "abc-123")).toEqual(["agy", "--resume", "abc-123"]);
  });

  it("parses AGY_PROGRAM_RESUME_ARGV strictly", () => {
    expect(parseStatedArgv('["agy-wrap","--flag"]')).toEqual(["agy-wrap", "--flag"]);
    expect(parseStatedArgv("[]")).toBeNull();
    expect(parseStatedArgv('["agy", 1]')).toBeNull();
    expect(parseStatedArgv("not json")).toBeNull();
    expect(parseStatedArgv(undefined)).toBeNull();
  });
});
