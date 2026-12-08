import { describe, expect, it } from "vitest";
import { unclaimedReadings, type Measured } from "./readings.ts";

/** A session that has spent something and measured its window. */
const measured: Measured = { percent: 42.7, window: 200_000, cost: "$0.42", speed: "31 t/s" };

const none: ReadonlySet<string> = new Set();

describe("a row whose frame drew nothing", () => {
  it("draws the share of the window with the window itself, and both meters", () => {
    const readings = unclaimedReadings(measured, none);
    expect(readings.context?.text).toBe("42% / 200k");
    expect(readings.cost?.text).toBe("$0.42");
    expect(readings.speed?.text).toBe("31 t/s");
  });

  it("keeps the share and the window one reading, so the two agree wherever they are drawn", () => {
    // The border and the row both ask `@agents/status` for it: the same words, the same thresholds.
    expect(unclaimedReadings(measured, none).context?.spans?.map((s) => s.text)).toEqual([
      "42%",
      " / 200k",
    ]);
  });

  it("leaves out a reading the host did not measure, rather than drawing a zero", () => {
    const readings = unclaimedReadings({ window: 200_000 }, none);
    expect(readings.context).toBeUndefined();
    expect(readings.cost).toBeUndefined();
    expect(readings.speed).toBeUndefined();
  });

  it("draws a share of zero, which is a measurement and not a missing one", () => {
    expect(unclaimedReadings({ percent: 0, window: 200_000 }, none).context?.text).toBe(
      "0% / 200k",
    );
  });

  it("keeps the share alone when the model declares no window", () => {
    expect(unclaimedReadings({ percent: 12, window: 0 }, none).context?.text).toBe("12%");
  });
});

describe("a row beside a border that drew some of them", () => {
  it("draws none of what the border claimed", () => {
    const readings = unclaimedReadings(measured, new Set(["context", "cost", "speed"]));
    expect(readings).toEqual({ context: undefined, cost: undefined, speed: undefined });
  });

  it("draws the meters the border had no room for, under the same reading as the border's", () => {
    const readings = unclaimedReadings(measured, new Set(["context"]));
    expect(readings.context).toBeUndefined();
    expect(readings.cost?.text).toBe("$0.42");
    expect(readings.speed?.text).toBe("31 t/s");
  });

  it("draws the share the border could not fit, even when it fit a meter", () => {
    // A border that drew no share is a border with no model to measure one against, or too narrow a
    // row: the reading itself is not lost, and the row's own ladder decides whether it has room.
    const readings = unclaimedReadings({ percent: 12, window: 200_000 }, new Set(["cost"]));
    expect(readings.context?.text).toBe("12% / 200k");
    expect(readings.cost).toBeUndefined();
  });
});
