import { cellWidth } from "@agents/kit-core/lines.ts";
import { describe, expect, it } from "vitest";
import { HIT_EFFORT, HIT_GIT, HIT_MODEL, HIT_OPEN, footerRow, footerParts } from "./row.ts";

/** A clean checkout on `footer-row`, as `git status --porcelain=v2 --branch` says it. */
const CLEAN =
  "# branch.oid 1111111111111111111111111111111111111111\n" + "# branch.head footer-row\n";
const host = (over: Partial<Parameters<typeof footerParts>[0]> = {}) => ({
  model: "claude-sonnet-5-5",
  cwd: "/home/me/work/agents",
  home: "/home/me",
  gitOutput: CLEAN,
  ...over,
});

/** The same with one unstaged change: the branch's dirty mark, and nothing else new. */
const DIRTY = `${CLEAN}1 .M N... 100644 100644 100644 aaaaaaa bbbbbbb README.md\n`;

/** The row's words, with the branch's glyph left out: a private-use character of the kit's font. */
const words = (spans: readonly { text: string }[]) =>
  spans
    .map((s) => s.text)
    .join("")
    .replace(/[\uE000-\uF8FF]/g, "");

/** The row's cells: the glyph is one cell wide, so a string's length is not its width. */
const width = (spans: readonly { text: string }[]) => cellWidth(spans.map((s) => s.text).join(""));

describe("footerParts", () => {
  it("says the model on the left and the checkout with its branch on the right", () => {
    const parts = footerParts(host());
    expect(parts.model.text).toBe("claude-sonnet-5-5");
    expect(parts.model.bold).toBe(true);
    expect(parts.path?.spans?.map((s) => s.text)).toEqual(["~/work/", "agents"]);
    expect(parts.git?.("full")?.text).toContain("footer-row");
  });

  it("makes each control pi's, on the part pi puts it on", () => {
    expect(footerParts(host()).model.action).toBe(HIT_MODEL);
    expect(footerParts(host()).path?.action).toBe(HIT_OPEN);
    expect(footerParts(host()).git?.("full")?.action).toBe(HIT_GIT);
    expect(footerParts(host({ effort: "medium" })).effort?.action).toBe(HIT_EFFORT);
  });

  it("draws no reading the host has not made: no percent, no cost, no effort", () => {
    const parts = footerParts(host());
    expect(parts.readings).toBeUndefined();
    expect(parts.cost).toBeUndefined();
    expect(parts.effort).toBeUndefined();
    // And nothing pi draws that Claude's mods are not told about.
    expect(parts.provider).toBeUndefined();
    expect(parts.speed).toBeUndefined();
    expect(parts.statuses).toBeUndefined();
  });

  it("draws the context, the cost and the effort once the host reports them", () => {
    const parts = footerParts(
      host({ context: { percent: 42, window: 200_000 }, costUsd: 0.1234, effort: "high" }),
    );
    expect(words(parts.readings ?? [])).toBe("42% / 200k");
    expect(parts.cost?.text).toBe("$0.12");
    expect(words([parts.effort!])).toBe(" high");
  });

  it("leaves a zero cost out, as pi's footer does for a session that spends no dollars", () => {
    expect(footerParts(host({ costUsd: 0 })).cost).toBeUndefined();
  });

  it("marks the branch dirty from the status it was given, and clean otherwise", () => {
    expect(footerParts(host({ gitOutput: DIRTY })).git?.("full")?.text).toContain("*");
    expect(footerParts(host()).git?.("full")?.text).not.toContain("*");
  });

  it("says the checkout alone where the folder is no repository", () => {
    const parts = footerParts(host({ gitOutput: undefined }));
    expect(parts.git?.("full")).toBeNull();
    expect(parts.path?.text).toBe("~/work/agents");
  });
});

describe("footerRow", () => {
  it("fills the whole width and carries a hit on every control's cells", () => {
    const row = footerRow(host({ context: { percent: 42, window: 200_000 }, costUsd: 0.5 }), 156);
    const text = words(row.spans);
    expect(width(row.spans)).toBe(156);
    expect(text.startsWith("claude-sonnet-5-5")).toBe(true);
    expect(text.trimEnd().endsWith("footer-row")).toBe(true);
    const hits = new Set(row.spans.map((s) => s.hit));
    expect(hits).toContain(HIT_MODEL);
    expect(hits).toContain(HIT_OPEN);
    expect(hits).toContain(HIT_GIT);
    // The readings are not controls: pi's footer gives them no action, and neither does this row.
    expect(row.spans.find((s) => s.text.includes("42%"))?.hit).toBeUndefined();
  });

  it("fills 156, 66 and 40 cells exactly", () => {
    for (const cells of [156, 66, 40])
      expect(
        width(
          footerRow(host({ context: { percent: 42, window: 200_000 }, costUsd: 0.5 }), cells).spans,
        ),
      ).toBe(cells);
  });

  it("gives up the readings before the checkout when the row is narrow", () => {
    const text = words(
      footerRow(host({ context: { percent: 42, window: 200_000 }, costUsd: 0.5 }), 40).spans,
    );
    expect(text).not.toContain("42%");
    expect(text).not.toContain("$0.50");
    expect(text).toContain("agents");
  });

  it("cuts the branch to its glyph rather than running past a very narrow row", () => {
    const row = footerRow(host({ model: "a-very-long-model-name-from-a-gateway" }), 40);
    expect(width(row.spans)).toBe(40);
    expect(words(row.spans)).not.toContain("footer-row");
  });
});
