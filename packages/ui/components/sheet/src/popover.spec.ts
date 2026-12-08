import { line, span, spansWidth } from "@agents/kit-core/lines.ts";
import { describe, expect, it } from "vitest";
import { popoverLeft, popoverLines, popoverSize } from "./popover.ts";

describe("a sheet above a control", () => {
  it("aligns to the click until either edge would leave the screen", () => {
    expect(popoverLeft(160, 56, 0)).toBe(1);
    expect(popoverLeft(160, 56, 83)).toBe(79);
    expect(popoverLeft(160, 56, 159)).toBe(103);
    expect(popoverLeft(4, 4, 2)).toBe(0);
  });

  it("fits the available cells without widening short or long menus beyond their bounds", () => {
    expect(popoverSize(20)).toBe(16);
    expect(popoverSize(160, 12)).toBe(24);
    expect(popoverSize(160, 40)).toBe(40);
    expect(popoverSize(160, 90)).toBe(56);
  });

  it("draws the first choice directly below the title and keeps its pointer target", () => {
    const rows = popoverLines({
      title: "Open folder",
      width: 24,
      body: [line([span("Zed")], "zed")],
    });
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => spansWidth(row.spans))).toEqual([24, 24, 24]);
    expect(rows[1]?.spans.some((s) => s.hit === "zed")).toBe(true);
  });
});
