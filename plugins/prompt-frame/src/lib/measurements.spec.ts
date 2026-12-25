import { describe, expect, it } from "vitest";
import { cellWidth } from "@agents/kit-core/lines.ts";
import type { Part } from "@agents/status/line.ts";
import { measurementLevels } from "./measurements.ts";

const CHIPS: Part[] = [
  { id: "tools", text: "\uf489", role: "dim", action: "tools", hitPad: 2 },
  { id: "thinking", text: "\uf0eb", role: "accent", action: "thinking", hitPad: 2 },
];

const METERS = [
  { id: "cost", text: "$0.42" },
  { id: "speed", text: "48 t/s" },
];

const levels = (over: Partial<Parameters<typeof measurementLevels>[0]> = {}) =>
  measurementLevels({ chips: CHIPS, percent: 12, window: 200_000, meters: METERS, ...over });

const text = (parts: readonly Part[]) => parts.map((p) => p.text).join(" | ");

describe("the border's readings", () => {
  it("leads with the two chips, then the context, then the meters", () => {
    expect(text(levels()[0] ?? [])).toBe("\uf489 | \uf0eb | 12% / 200k | $0.42 | 48 t/s");
  });

  it("claims the readings by the ids the footer measured them under, so each can be left out", () => {
    // The border tells the footer which of these it drew; the ids are the contract between the two.
    const ids = (level: readonly Part[]) =>
      level.map((part) => part.id).filter((id) => id !== "tools" && id !== "thinking");
    expect(ids(levels()[0] ?? [])).toEqual(["context", "cost", "speed"]);
    expect(ids(levels()[2] ?? [])).toEqual(["context"]);
    expect(ids(levels()[3] ?? [])).toEqual(["context"]);
  });

  it("gives up the furthest meter first, so a narrow border keeps the cost", () => {
    const steps = levels().map(text);
    expect(steps[1]).toBe("\uf489 | \uf0eb | 12% / 200k | $0.42");
    expect(steps[2]).toBe("\uf489 | \uf0eb | 12% / 200k");
  });

  it("drops the window before the share, and keeps the chips to the end", () => {
    const steps = levels().map(text);
    expect(steps[3]).toBe("\uf489 | \uf0eb | 12%");
    expect(steps[3]).toContain("\uf489");
  });

  it("has nothing but the chips when the context cannot be measured", () => {
    expect(levels({ percent: undefined }).map(text)).toEqual([
      "\uf489 | \uf0eb | $0.42 | 48 t/s",
      "\uf489 | \uf0eb | $0.42",
      "\uf489 | \uf0eb",
    ]);
  });

  it("measures a wide reading in cells, not characters", () => {
    const level = levels({ meters: [{ id: "cost", text: "費用 42" }] })[0] ?? [];
    const meter = level[level.length - 1];
    expect(meter?.text).toBe("費用 42");
    expect(cellWidth(meter?.text ?? "")).toBe(7);
  });
});
