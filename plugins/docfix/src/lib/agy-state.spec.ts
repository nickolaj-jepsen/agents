import { describe, expect, it } from "vitest";
import {
  drainPending,
  EMPTY_STATE,
  extractDocPaths,
  parseState,
  queuePending,
} from "./agy-state.ts";

describe("docfix agy-state", () => {
  it("extracts paths from read_file and run_command", () => {
    expect(extractDocPaths("read_file", { Path: "/repo/README.md" })).toEqual(["/repo/README.md"]);
    expect(extractDocPaths("run_command", { CommandLine: "cat docs/guide.md" })).toEqual([
      "docs/guide.md",
    ]);
    expect(extractDocPaths("write_file", { Path: "/repo/README.md" })).toEqual([]);
  });

  it("deduplicates queued paths and drains them into seen", () => {
    const q1 = queuePending(EMPTY_STATE, ["README.md", "docs/a.md", "README.md"]);
    expect(q1.pending).toEqual(["README.md", "docs/a.md"]);
    const { drained, next } = drainPending(q1);
    expect(drained).toEqual(["README.md", "docs/a.md"]);
    expect(next.pending).toEqual([]);
    expect(next.seen).toEqual(["README.md", "docs/a.md"]);
    const q2 = queuePending(next, ["README.md", "docs/b.md"]);
    expect(q2.pending).toEqual(["docs/b.md"]);
  });

  it("parses malformed state as empty", () => {
    expect(parseState("not json")).toEqual(EMPTY_STATE);
    expect(parseState(undefined)).toEqual(EMPTY_STATE);
    expect(parseState('{"seen":["a.md",1],"pending":["b.md"]}')).toEqual({
      seen: ["a.md"],
      pending: ["b.md"],
    });
  });
});
