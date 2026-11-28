import { describe, expect, it } from "vitest";
import { DEFAULT_LIMIT_WARN, NEUTRAL, parseConfig, readConfig } from "./config.ts";

describe("the machine's own words on the row", () => {
  it("is the neutral configuration when nothing is configured", () => {
    expect(readConfig(undefined)).toEqual({ config: NEUTRAL, problems: [] });
    expect(NEUTRAL).toEqual({ profile: undefined, fast: false, limits: undefined });
    // A file with no optional word in it is neutral too, and not a problem.
    expect(parseConfig({})).toEqual({ config: NEUTRAL, problems: [] });
  });

  it("takes the three settings ticket 06 supplies: a profile badge, fast mode, and the limit threshold", () => {
    expect(parseConfig({ profile: "work", fast: true, limits: { warn: 70 } })).toEqual({
      config: { profile: "work", fast: true, limits: { warn: 70 } },
      problems: [],
    });
  });

  it("warns about a limit at 70% of the window unless the machine says otherwise", () => {
    expect(DEFAULT_LIMIT_WARN).toBe(70);
    expect(parseConfig({ limits: {} }).config.limits).toEqual({ warn: 70 });
  });

  it("refuses a field of the wrong type and keeps the neutral value for it", () => {
    const { config, problems } = parseConfig({
      profile: 7,
      fast: "yes",
      limits: { warn: "high" },
      extra: true,
    });
    expect(config).toEqual(NEUTRAL);
    expect(problems.map((p) => p.where).sort()).toEqual([
      "extra",
      "fast",
      "limits.warn",
      "profile",
    ]);
  });

  it("refuses a threshold outside the hundred a percentage lives in", () => {
    expect(parseConfig({ limits: { warn: -1 } }).problems).toHaveLength(1);
    expect(parseConfig({ limits: { warn: 101 } }).problems).toHaveLength(1);
    expect(parseConfig({ limits: { warn: 0 } }).config.limits).toEqual({ warn: 0 });
    expect(parseConfig({ limits: { warn: 100 } }).config.limits).toEqual({ warn: 100 });
  });

  it("refuses a document that is not an object, and one that is not JSON", () => {
    expect(parseConfig([]).problems).toEqual([{ where: "", problem: "expected an object" }]);
    expect(readConfig("nope").problems[0]?.problem).toContain("not JSON");
    expect(readConfig("nope").config).toEqual(NEUTRAL);
  });

  it("keeps a blank profile word out of the row", () => {
    expect(parseConfig({ profile: "   " }).problems).toHaveLength(1);
    expect(parseConfig({ profile: "  work  " }).config.profile).toBe("work");
  });
});
