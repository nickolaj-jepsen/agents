import { describe, expect, it, vi } from "vitest";
import type { ContextUsage, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createStats } from "./stats.ts";

type FakeModel = NonNullable<ExtensionContext["model"]>;

const model = (provider: string, id: string): FakeModel =>
  ({ provider, id, name: id, reasoning: false, contextWindow: 200_000 }) as unknown as FakeModel;

const assistantEntry = (cost: number) => ({
  type: "message",
  message: {
    role: "assistant",
    usage: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, cost: { total: cost } },
  },
});

describe("createStats", () => {
  it("memoizes stats and context by sessionId, leafId, and model key, and clears on reset()", () => {
    let sessionId = "s-1";
    let leafId = "leaf-1";
    let entries = [assistantEntry(0.1)];
    let usage: ContextUsage = { tokens: 1000, contextWindow: 200_000, percent: 1 };

    const getEntries = vi.fn(() => entries);
    const getContextUsage = vi.fn(() => usage);
    const ctx = {
      sessionManager: {
        getSessionId: () => sessionId,
        getLeafId: () => leafId,
        getEntries,
      },
      getContextUsage,
    } as unknown as ExtensionContext;

    const stats = createStats();
    const m1 = model("anthropic", "claude-sonnet-4");
    const m2 = model("openai", "gpt-5");

    // Repeated calls with the same key hit the cache.
    expect(stats.statsFor(ctx, m1).cost).toBeCloseTo(0.1);
    expect(stats.statsFor(ctx, m1).cost).toBeCloseTo(0.1);
    expect(stats.contextFor(ctx, m1)?.percent).toBe(1);
    expect(stats.contextFor(ctx, m1)?.percent).toBe(1);
    expect(getEntries).toHaveBeenCalledTimes(1);
    expect(getContextUsage).toHaveBeenCalledTimes(1);

    // Moving the leaf invalidates both caches.
    leafId = "leaf-2";
    entries = [assistantEntry(0.1), assistantEntry(0.25)];
    usage = { tokens: 4000, contextWindow: 200_000, percent: 2 };
    expect(stats.statsFor(ctx, m1).cost).toBeCloseTo(0.35);
    expect(stats.contextFor(ctx, m1)?.percent).toBe(2);
    expect(getEntries).toHaveBeenCalledTimes(2);
    expect(getContextUsage).toHaveBeenCalledTimes(2);

    // Switching models invalidates both caches.
    expect(stats.statsFor(ctx, m2).cost).toBeCloseTo(0.35);
    expect(stats.contextFor(ctx, m2)?.percent).toBe(2);
    expect(getEntries).toHaveBeenCalledTimes(3);
    expect(getContextUsage).toHaveBeenCalledTimes(3);

    // Switching sessions invalidates both caches.
    sessionId = "s-2";
    entries = [assistantEntry(0.5)];
    usage = { tokens: 10_000, contextWindow: 200_000, percent: 5 };
    expect(stats.statsFor(ctx, m2).cost).toBeCloseTo(0.5);
    expect(stats.contextFor(ctx, m2)?.percent).toBe(5);
    expect(getEntries).toHaveBeenCalledTimes(4);
    expect(getContextUsage).toHaveBeenCalledTimes(4);

    // Explicit reset invalidates even when sessionId, leafId, and model are unchanged.
    entries = [assistantEntry(0.9)];
    usage = { tokens: 20_000, contextWindow: 200_000, percent: 10 };
    stats.reset();
    expect(stats.statsFor(ctx, m2).cost).toBeCloseTo(0.9);
    expect(stats.contextFor(ctx, m2)?.percent).toBe(10);
    expect(getEntries).toHaveBeenCalledTimes(5);
    expect(getContextUsage).toHaveBeenCalledTimes(5);
  });
});
