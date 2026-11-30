import { describe, expect, it } from "vitest";
import { labelSpans, OPEN_HIT } from "./label.ts";

/** A checkout on `probe-footer` with one unstaged change, as `git status --porcelain=v2` says it. */
const DIRTY =
  "# branch.oid 1111111111111111111111111111111111111111\n" +
  "# branch.head probe-footer\n" +
  "1 .M N... 100644 100644 100644 aaaaaaa bbbbbbb README.md\n";

/** The words, with the branch's glyph left out: it is a private-use character of the kit's font. */
const text = (spans: { text: string }[]) =>
  spans
    .map((s) => s.text)
    .join("")
    .replace(/[\uE000-\uF8FF]/g, "");

describe("labelSpans", () => {
  it("says the model, the checkout's name and the branch, as the status line orders them", () => {
    const spans = labelSpans({
      model: "claude-sonnet-5-5",
      cwd: "/tmp/run/cwd",
      gitOutput: DIRTY,
      columns: 120,
    });
    expect(text(spans)).toBe("claude-sonnet-5-5  cwd  probe-footer* Open");
  });

  it("makes every span the one control", () => {
    const spans = labelSpans({ model: "m", cwd: "/tmp/cwd", gitOutput: DIRTY, columns: 120 });
    expect(spans.every((s) => s.hit === OPEN_HIT)).toBe(true);
  });

  it("gives the branch away first when the row is narrow, and keeps the action word", () => {
    const spans = labelSpans({
      model: "claude-sonnet-5-5",
      cwd: "/tmp/cwd",
      gitOutput: DIRTY,
      columns: 20,
    });
    expect(text(spans)).toBe("claude-…    cwd Open");
    expect(text(spans).length).toBeLessThanOrEqual(20);
  });

  it("says the checkout alone where the folder is no repository", () => {
    const spans = labelSpans({ model: "m", cwd: "/tmp/checkout", columns: 120 });
    expect(text(spans)).toBe("m  checkout Open");
  });
});
