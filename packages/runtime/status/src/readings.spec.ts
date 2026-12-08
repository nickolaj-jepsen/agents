import { describe, expect, it } from "vitest";
import { cellWidth } from "@agents/kit-core/lines.ts";
import {
  contextPart,
  contextRole,
  EFFORT_GLYPH,
  effortPart,
  ERROR_PCT,
  WARN_PCT,
} from "./readings.ts";

describe("the context reading", () => {
  it("says the share used and the window it is a share of", () => {
    const part = contextPart(12.7, 200_000, "tree");
    expect(part?.id).toBe("context");
    expect(part?.action).toBe("tree");
    expect(part?.text).toBe("12% / 200k");
    // The percentage is the measurement, in the context's own colour; the window stands quieter.
    expect(part?.spans?.map((s) => s.role)).toEqual(["dim", "dim"]);
    expect(contextPart(90, 200_000)?.spans?.map((s) => s.role)).toEqual(["error", "dim"]);
  });

  it("names no control where the host has none", () => {
    expect(contextPart(12, 200_000)?.action).toBeUndefined();
  });

  it("leaves the window out when the model declares none", () => {
    expect(contextPart(12, 0)?.text).toBe("12%");
  });

  it("is absent, not zero, when the host has measured nothing", () => {
    expect(contextPart(undefined)).toBeUndefined();
    expect(contextPart(null)).toBeUndefined();
    expect(contextPart(Number.NaN)).toBeUndefined();
  });

  it("leaves the neutral colour until the fill is worth acting on", () => {
    expect(contextRole(0)).toBe("dim");
    expect(contextRole(WARN_PCT - 1)).toBe("dim");
    expect(contextRole(WARN_PCT)).toBe("warning");
    expect(contextRole(ERROR_PCT)).toBe("error");
    expect(contextRole(100)).toBe("error");
  });
});

describe("the effort chip", () => {
  it("names the level behind the bolt both hosts draw", () => {
    const part = effortPart("high");
    expect(part?.text).toBe(`${EFFORT_GLYPH} high`);
    expect(part?.id).toBe("effort");
    expect(cellWidth(part?.text ?? "")).toBe(6);
  });

  it("is absent when the host names no level", () => {
    expect(effortPart(undefined)).toBeUndefined();
    expect(effortPart("  ")).toBeUndefined();
  });

  it("takes the host's own style for it", () => {
    expect(effortPart("low", { role: "accent", action: "effort" })).toEqual({
      id: "effort",
      text: `${EFFORT_GLYPH} low`,
      role: "accent",
      action: "effort",
    });
  });
});
