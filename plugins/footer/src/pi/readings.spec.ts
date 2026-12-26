import { describe, expect, it } from "vitest";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { READINGS_OFFER, READINGS_REQUEST, type ReadingsOffer } from "@agents/status/channel.ts";
import { createReadings, publishReadings } from "./readings.ts";
import { createState } from "./state.ts";
import type { StatsReader } from "./stats.ts";

const makeCtx = (opts: {
  model?: unknown;
  idle?: boolean;
  usage?: { percent?: number; contextWindow: number } | undefined;
}): ExtensionContext =>
  ({
    model: opts.model,
    isIdle: () => opts.idle ?? true,
    getContextUsage: () => opts.usage,
  }) as unknown as ExtensionContext;

const makeStats = (
  stats: { cost: number; cacheHit: number | undefined; speed: number | undefined },
  context?: { percent?: number; contextWindow: number },
): StatsReader => ({
  statsFor: () => stats,
  contextFor: () => context as ReturnType<StatsReader["contextFor"]>,
  reset: () => {},
});

describe("createReadings", () => {
  it("hands border claims over once per frame and clears them on read or reset", () => {
    const state = createState();
    state.ctx = makeCtx({ model: { contextWindow: 200_000, cost: { input: 3, output: 15 } } });
    const readings = createReadings(
      state,
      makeStats(
        { cost: 0.42, cacheHit: undefined, speed: undefined },
        { percent: 25, contextWindow: 200_000 },
      ),
    );

    expect([...readings.claimed()]).toEqual([]);

    const border = readings.border();
    expect(border.percent).toBe(25);
    expect(border.window).toBe(200_000);
    expect(border.meters).toEqual([{ id: "cost", text: "$0.42" }]);

    border.drew?.(["context", "cost"]);
    expect([...readings.claimed()]).toEqual(["context", "cost"]);
    // Second read sees an empty claim until the border draws again.
    expect([...readings.claimed()]).toEqual([]);

    border.drew?.(["context"]);
    readings.reset();
    expect([...readings.claimed()]).toEqual([]);
  });

  it("gates cost by paid models or positive spend, and tolerates a model without a cost object", () => {
    const state = createState();

    // Free model with zero spend shows no cost.
    state.ctx = makeCtx({ model: { contextWindow: 128_000, cost: { input: 0, output: 0 } } });
    let readings = createReadings(
      state,
      makeStats({ cost: 0, cacheHit: undefined, speed: undefined }),
    );
    expect(readings.measure().cost).toBeUndefined();

    // Model missing `cost` entirely does not throw and shows no cost at zero spend.
    state.ctx = makeCtx({ model: { contextWindow: 128_000 } });
    readings = createReadings(state, makeStats({ cost: 0, cacheHit: undefined, speed: undefined }));
    expect(readings.measure().cost).toBeUndefined();

    // Paid model shows $0.00 even before spending.
    state.ctx = makeCtx({ model: { contextWindow: 200_000, cost: { input: 3, output: 15 } } });
    readings = createReadings(state, makeStats({ cost: 0, cacheHit: undefined, speed: undefined }));
    expect(readings.measure().cost).toBe("$0.00");

    // Free model with positive recorded cost formats it.
    state.ctx = makeCtx({ model: { contextWindow: 128_000, cost: { input: 0, output: 0 } } });
    readings = createReadings(
      state,
      makeStats({ cost: 1.25, cacheHit: undefined, speed: undefined }),
    );
    expect(readings.measure().cost).toBe("$1.25");
  });

  it("shows speed only while busy and finite > 0, and preserves measured percent: 0", () => {
    const state = createState();
    state.ctx = makeCtx({ model: { contextWindow: 200_000 }, idle: false });
    const readings = createReadings(
      state,
      makeStats(
        { cost: 0, cacheHit: undefined, speed: 42.6 },
        { percent: 0, contextWindow: 200_000 },
      ),
    );
    expect(readings.measure()).toEqual({
      percent: 0,
      window: 200_000,
      cost: undefined,
      speed: "43 t/s",
    });

    // Idle hides speed even when the previous reply had a measured speed.
    state.ctx = makeCtx({ model: { contextWindow: 200_000 }, idle: true });
    expect(readings.measure().speed).toBeUndefined();

    // Non-finite or zero speed is omitted even while busy.
    state.ctx = makeCtx({ model: { contextWindow: 200_000 }, idle: false });
    const zeroSpeed = createReadings(state, makeStats({ cost: 0, cacheHit: undefined, speed: 0 }));
    expect(zeroSpeed.measure().speed).toBeUndefined();
    const nanSpeed = createReadings(
      state,
      makeStats({ cost: 0, cacheHit: undefined, speed: Number.NaN }),
    );
    expect(nanSpeed.measure().speed).toBeUndefined();
  });
});

describe("publishReadings", () => {
  it("emits offers on session_start and READINGS_REQUEST, and resets claims on start/shutdown", () => {
    const state = createState();
    const readings = createReadings(
      state,
      makeStats({ cost: 0, cacheHit: undefined, speed: undefined }),
    );
    const hooks = new Map<string, (() => void)[]>();
    const bus = new Map<string, ((data: unknown) => void)[]>();
    const emitted: { channel: string; payload: unknown }[] = [];

    const pi = {
      on: (event: string, fn: () => void) => {
        hooks.set(event, [...(hooks.get(event) ?? []), fn]);
      },
      events: {
        on: (channel: string, fn: (data: unknown) => void) => {
          bus.set(channel, [...(bus.get(channel) ?? []), fn]);
        },
        emit: (channel: string, payload: unknown) => {
          emitted.push({ channel, payload });
          for (const fn of bus.get(channel) ?? []) fn(payload);
        },
      },
    } as unknown as ExtensionAPI;

    publishReadings(pi, readings);

    // Frame loaded after footer asks via READINGS_REQUEST and gets an offer back.
    pi.events.emit(READINGS_REQUEST, undefined);
    const firstOffer = emitted.find((e) => e.channel === READINGS_OFFER)?.payload as ReadingsOffer;
    expect(typeof firstOffer?.border).toBe("function");

    // Claim made before session_start is cleared on session_start, and a fresh offer is emitted.
    firstOffer.border().drew?.(["context"]);
    for (const fn of hooks.get("session_start") ?? []) fn();
    expect([...readings.claimed()]).toEqual([]);
    expect(emitted.filter((e) => e.channel === READINGS_OFFER)).toHaveLength(2);

    // session_shutdown clears pending claims.
    firstOffer.border().drew?.(["cost"]);
    for (const fn of hooks.get("session_shutdown") ?? []) fn();
    expect([...readings.claimed()]).toEqual([]);
  });
});
