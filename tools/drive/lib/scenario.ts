/**
 * Plays scenarios (`@agents/testkit/scenario.ts`): the steps on a session, reaching a scenario's
 * screen, and finding the scenario files and snapshots of the packages.
 */
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Resolved, ScenarioSet, Step } from "@agents/testkit/scenario.ts";
import type { HarnessName } from "./harness.ts";
import { entries } from "./find.ts";
import { e2ePackage } from "./packages.ts";
import { Session, type Size } from "./session.ts";

export {
  barOn,
  logged,
  modLoadError,
  resolveScenario,
  scenarios,
  slashCommand,
  type Resolved,
  type Scenario,
  type ScenarioSet,
  type Step,
} from "@agents/testkit/scenario.ts";

export async function play(session: Session, steps: Step[]) {
  for (const [i, step] of steps.entries()) {
    // A `wait` that follows says what to be still for: the step before it need not.
    const o = { settle: !("wait" in (steps[i + 1] ?? {})) };
    if ("type" in step) await session.type(step.type, o);
    else if ("paste" in step) await session.paste(step.paste, o);
    else if ("press" in step)
      await session.press(Array.isArray(step.press) ? step.press : [step.press], o);
    else if ("click" in step) await session.click(step.click, 1, o);
    else if ("doubleClick" in step) await session.click(step.doubleClick, 2, o);
    else if ("hover" in step) await session.hover(step.hover, o);
    else if ("wait" in step) {
      await session.wait(step.wait, { gone: step.gone, timeout: step.timeout });
      // What a `wait` saw may still be drawing, and a click or key sent now can land before the
      // screen is wired to take it: be still before the next move, unless that is another wait.
      if (steps[i + 1] && !("wait" in steps[i + 1]!)) await session.settle();
    } else if ("sleep" in step) await new Promise((r) => setTimeout(r, step.sleep));
    else if ("resize" in step) await session.resize(step.resize[0], step.resize[1]);
    else await step.run(session);
  }
}

/** Starts the scenario's agent and plays its steps; the session is left on the screen. */
export async function reach(
  r: Resolved,
  backend: "lib" | "daemon",
  name: string,
  runDir?: string,
  onFailure = failShot,
) {
  const session = await Session.open({
    harness: r.harness,
    start: r.start,
    setup: r.setup,
    size: r.size,
    backend,
    name,
    runDir,
  });
  session.masks = r.mask;
  try {
    await play(session, r.steps);
    await session.settle();
  } catch (err) {
    await onFailure(session, r).catch(() => undefined);
    await session.close();
    throw err;
  }
  return session;
}

/** The screen a scenario stopped on, as a PNG beside its snapshots (git-ignored); an expected failure needs none. */
export async function failShot(session: Session, r: Resolved) {
  if (r.expectFail) return;
  const path = snapshotPath(r, r.size, "png").replace(/@.*$/, "@failed.actual.png");
  await session.png(path).catch(() => undefined);
}

// ---- discovery

/** The driver's own folder (`tools/drive`). */
export const driveRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Every terminal `<harness>.scenarios.ts` (claude, pi) of the packages `plugin` stands for, or of all
 * packages with e2e scenarios: `kit` is every kit package and `apps` every plugin and app.
 */
export function scenarioFiles(
  plugin?: string,
): { plugin: string; harness: HarnessName; file: string }[] {
  return entries(plugin || undefined, ["claude", "pi"]).map((e) => ({
    plugin: e.package,
    harness: e.harness as HarnessName,
    file: e.file,
  }));
}

export async function loadSet(file: string): Promise<ScenarioSet> {
  const mod = (await import(pathToFileURL(file).href)) as { default: ScenarioSet };
  return mod.default;
}

/** Where a state's snapshot lives; the PNG beside it has the same stem. */
export const snapshotPath = (r: Resolved, size: Size, ext: "snap" | "png") => {
  const pkg = e2ePackage(r.plugin);
  if (!pkg) throw new Error(`no package ${r.plugin} with an e2e folder`);
  return join(pkg.e2e, "__snapshots__", r.harness, `${r.name}@${size[0]}x${size[1]}.${ext}`);
};
