import { describe, expect, it } from "vitest";
import { cacheWord, MODE_WORDS, modeWord } from "./words.ts";
import { cellWidth } from "@agents/kit-core/lines.ts";

describe("the cache word", () => {
  it("says `cache cold` in the warning role when Claude's prompt cache has expired", () => {
    expect(cacheWord({ isCold: true })).toEqual({
      id: "cache",
      text: "cache cold",
      role: "warning",
    });
  });

  it("gives pi's low hit rate and Claude's expired cache the same id and role", () => {
    const pi = cacheWord({ hitPercent: 70 });
    const claude = cacheWord({ isCold: true });
    expect(pi?.text).toBe("cache 70%");
    expect(pi?.id).toBe(claude?.id);
    expect(pi?.role).toBe(claude?.role);
  });

  it("keeps pi's escalation: an error under half, a warning under nine tenths", () => {
    expect(cacheWord({ hitPercent: 49.6 })).toMatchObject({ text: "cache 50%", role: "error" });
    expect(cacheWord({ hitPercent: 89 })?.role).toBe("warning");
  });

  it("speaks only when the cache is bad", () => {
    expect(cacheWord({ hitPercent: 90 })).toBeUndefined();
    expect(cacheWord({ hitPercent: 100 })).toBeUndefined();
    expect(cacheWord({ isCold: false })).toBeUndefined();
    expect(cacheWord({})).toBeUndefined();
  });
});

describe("the permission mode word", () => {
  it("names each mode but the default with Claude's glyph, in its colour", () => {
    expect(modeWord("plan")).toEqual({ id: "mode", text: "⏸ plan", role: "plan" });
    expect(modeWord("acceptEdits")).toMatchObject({ text: "⏵⏵ accept edits", role: "edits" });
    expect(modeWord("auto")).toMatchObject({ text: "⏵⏵ auto", role: "warning" });
    expect(modeWord("dontAsk")).toMatchObject({ text: "⏵⏵ don't ask", role: "warning" });
    expect(modeWord("bypassPermissions")).toMatchObject({ text: "⏵⏵ bypass", role: "error" });
    expect(Object.keys(MODE_WORDS)).toHaveLength(5);
  });

  it("draws each glyph in one cell, as Claude's line does", () => {
    expect(cellWidth("⏸ plan")).toBe(6);
    expect(cellWidth("⏵⏵ auto")).toBe(7);
  });

  it("says nothing in the default mode, an unknown one or before the host answers", () => {
    expect(modeWord("default")).toBeUndefined();
    expect(modeWord("somethingNew")).toBeUndefined();
    expect(modeWord(undefined)).toBeUndefined();
  });
});
