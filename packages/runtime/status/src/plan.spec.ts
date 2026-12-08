import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIMIT_WARN,
  NEUTRAL_PLAN,
  parsePlanConfig,
  planParts,
  readPlanConfig,
  wallClock,
} from "./plan.ts";

/** The local wall clock of an instant, read through the platform's own formatting. */
const clock = (epoch: number) =>
  new Date(epoch * 1000).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

describe("the machine's own words", () => {
  it("is the neutral document when nothing is configured", () => {
    expect(readPlanConfig(undefined)).toEqual({ config: NEUTRAL_PLAN, problems: [] });
    expect(NEUTRAL_PLAN).toEqual({ profile: undefined, fast: false, limits: undefined });
    // A file with no optional word in it is neutral too, and not a problem.
    expect(parsePlanConfig({})).toEqual({ config: NEUTRAL_PLAN, problems: [] });
  });

  it("takes the three settings a machine supplies: a profile badge, fast mode, and the threshold", () => {
    expect(parsePlanConfig({ profile: "work", fast: true, limits: { warn: 70 } })).toEqual({
      config: { profile: "work", fast: true, limits: { warn: 70 } },
      problems: [],
    });
  });

  it("warns about a limit at 70% of the window unless the machine says otherwise", () => {
    expect(DEFAULT_LIMIT_WARN).toBe(70);
    expect(parsePlanConfig({ limits: {} }).config.limits).toEqual({ warn: 70 });
  });

  it("refuses a field of the wrong type and keeps the neutral value for it", () => {
    const { config, problems } = parsePlanConfig({
      profile: 7,
      fast: "yes",
      limits: { warn: "high" },
      extra: true,
    });
    expect(config).toEqual(NEUTRAL_PLAN);
    expect(problems.map((p) => p.where).sort()).toEqual([
      "extra",
      "fast",
      "limits.warn",
      "profile",
    ]);
  });

  it("refuses a threshold outside the hundred a percentage lives in, and a blank profile", () => {
    expect(parsePlanConfig({ limits: { warn: 140 } }).problems).toEqual([
      { where: "limits.warn", problem: "expected a number from 0 to 100" },
    ]);
    expect(parsePlanConfig({ profile: "   " }).problems).toEqual([
      { where: "profile", problem: "expected a word" },
    ]);
  });

  it("reports a document that is not JSON at all", () => {
    const { config, problems } = readPlanConfig("{ profile: work }");
    expect(config).toEqual(NEUTRAL_PLAN);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.where).toBe("");
    expect(problems[0]?.problem).toMatch(/^not JSON:/);
  });
});

describe("what the document draws on the row", () => {
  const configured = (over: Partial<Parameters<typeof planParts>[0]> = {}) => ({
    profile: "work",
    fast: true,
    limits: { warn: 70 },
    ...over,
  });

  it("draws nothing at all for the neutral document", () => {
    const parts = planParts(NEUTRAL_PLAN, { fast: true, limits: { fiveHour: { percent: 99 } } });
    expect(parts.profile).toBeUndefined();
    expect(parts.statuses).toEqual([]);
    expect(parts.alarms).toEqual([]);
  });

  it("draws the profile as a warning badge that leads the row", () => {
    expect(planParts(configured()).profile).toEqual({
      id: "profile",
      text: "work",
      short: "work",
      role: "warning",
    });
  });

  it("cleans the badge of control characters a configuration file can carry", () => {
    expect(planParts(configured({ profile: "work\u001b[2J\u0007 shop " })).profile?.text).toBe(
      "work shop",
    );
  });

  it("names fast mode only where the machine asks for it and the host is in it", () => {
    expect(planParts(configured(), { fast: true }).statuses).toEqual([
      { id: "fast", text: "fast" },
    ]);
    expect(planParts(configured(), { fast: false }).statuses).toEqual([]);
    // No reading either way: the word is left out rather than assumed.
    expect(planParts(configured(), {}).statuses).toEqual([]);
    expect(planParts(configured({ fast: false }), { fast: true }).statuses).toEqual([]);
  });

  it("draws a window from the configured fill, with the local clock the five-hour one resets at", () => {
    const resetsAt = 1_796_000_000;
    expect(
      planParts(configured(), { limits: { fiveHour: { percent: 82.4, resetsAt } } }).alarms,
    ).toEqual([{ id: "limit-5h", text: `5h 82% ↻${clock(resetsAt)}`, role: "warning" }]);
    // The weekly window has no clock: a week away is not a time of day.
    expect(planParts(configured(), { limits: { sevenDay: { percent: 71 } } }).alarms).toEqual([
      { id: "limit-7d", text: "7d 71%", role: "warning" },
    ]);
    expect(wallClock(resetsAt)).toBe(clock(resetsAt));
  });

  it("warns at the threshold and above it, and says nothing below", () => {
    const at = (percent: number) =>
      planParts(configured({ limits: { warn: 70 } }), { limits: { sevenDay: { percent } } }).alarms;
    expect(at(69.9)).toEqual([]);
    expect(at(70)).toEqual([{ id: "limit-7d", text: "7d 70%", role: "warning" }]);
    // A host may report above 100 once a limit is exceeded.
    expect(at(104)).toEqual([{ id: "limit-7d", text: "7d 104%", role: "warning" }]);
  });

  it("keeps a window the host did not report absent, and draws a measured zero", () => {
    // A machine that warns at nothing in particular: 0% is a reading of nothing used, and is drawn.
    const none = configured({ limits: { warn: 0 } });
    expect(planParts(none, { limits: { sevenDay: { percent: 0 } } }).alarms).toEqual([
      { id: "limit-7d", text: "7d 0%", role: "warning" },
    ]);
    // The window the host never sent is not a zero: it is absent, whatever the threshold.
    expect(planParts(none, { limits: {} }).alarms).toEqual([]);
    expect(planParts(none, {}).alarms).toEqual([]);
    // Under the default threshold a measured zero is below the word's own bar, and draws nothing.
    expect(planParts(configured(), { limits: { sevenDay: { percent: 0 } } }).alarms).toEqual([]);
  });
});
