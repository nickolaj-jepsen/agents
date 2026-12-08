/**
 * Plays every scenario of an app or kit package in its real agent and compares the screen
 * at each size with its stored snapshot. It starts Claude Code and pi, so it runs as the `e2e` task
 * of each package that has scenarios (`drive test <package>`), not as part of the generic `test`.
 *
 * The scenarios run first, together, in `lib/runner.ts` (sessions side by side, a chain of
 * scenarios in one session); the tests then read what each came to.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prune, settleCapture, unclaimed, updating } from "./lib/check.ts";
import { options } from "./lib/options.ts";
import { loadSet, resolveScenario, scenarioFiles, type ScenarioSet } from "./lib/scenario.ts";
import { realStage, runAll, type Outcome } from "./lib/runner.ts";

const sets: ScenarioSet[] = [];
for (const { file } of scenarioFiles(options.package)) {
  const set = await loadSet(file);
  // A screen with `snapshots: false` is for live mode and `goto`: no test, no snapshot.
  const scenarios = Object.fromEntries(
    Object.entries(set.scenarios).filter(([, s]) => s.snapshots !== false),
  );
  sets.push({ ...set, scenarios });
}

// A known failure passes while it fails (`expectFail`), and fails the day it is fixed.
const titleOf = (set: ScenarioSet, name: string) => {
  const why = resolveScenario(set, name).expectFail;
  return why ? `${name} (known failure: ${why})` : name;
};

/** Mirrors `vitest -t`: the pattern is tested against the whole test name. */
const filter = options.filter ? new RegExp(options.filter) : undefined;
const wanted = (plugin: string, harness: string, name: string) => {
  if (!filter) return true;
  const set = sets.find((s) => s.plugin === plugin && s.harness === harness);
  return !!set && filter.test(`${plugin} in ${harness} ${titleOf(set, name)}`);
};

let outcomes = new Map<string, Outcome>();
beforeAll(async () => {
  const done = await runAll(sets, wanted, realStage);
  outcomes = done.outcomes;
  // An update accepts what the scenarios are now, so what none of them claims goes with it.
  // `sets` hold every tested scenario whatever the filter, so a filtered update prunes rightly too.
  if (updating()) for (const gone of prune(sets)) console.error(`e2e: removed ${gone}`);
  console.error(
    `e2e: ${outcomes.size} scenarios in ${done.stats.sessions} sessions, ` +
      `${done.stats.seconds.toFixed(0)}s`,
  );
}, 3_600_000);

for (const set of sets) {
  describe(`${set.plugin} in ${set.harness}`, () => {
    for (const name of Object.keys(set.scenarios)) {
      const r = resolveScenario(set, name);
      (r.expectFail ? it.fails : it)(titleOf(set, name), () => {
        const got = outcomes.get(`${set.plugin}/${set.harness}/${name}`);
        if (!got) throw new Error("the scenario did not run");
        if (got.error) throw got.error;
        // Settle every size first, so each leaves its own evidence, then fail on the first.
        const failed = got.captures.flatMap((c) => {
          const wrong = settleCapture(c);
          return wrong ? [{ c, wrong }] : [];
        });
        const first = failed[0];
        // A fault has no screens to compare: both are empty, and would pass as equal.
        if (first?.c.fault) throw new Error(first.wrong);
        if (first) expect(first.c.actual, first.wrong).toBe(first.c.expected ?? "(no snapshot)");
      });
    }
  });
}

// A snapshot no scenario is committed at is never compared, and a review still has to read past it.
describe("snapshots", () => {
  it("each belong to a scenario", () => {
    expect(unclaimed(sets), "remove them with `drive test --update`").toEqual([]);
  });
});
