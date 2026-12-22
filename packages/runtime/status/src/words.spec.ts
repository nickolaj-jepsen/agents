import { describe, expect, it } from "vitest";
import { cacheWord } from "./words.ts";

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
