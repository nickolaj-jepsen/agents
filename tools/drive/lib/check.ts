/**
 * Captures a scenario's screen at each of its sizes. The gate's `capture` reads it against the
 * stored snapshot: a difference fails, `settleCapture` accepts or leaves the evidence, and the PNG
 * beside each snapshot is for review only (it is not committed, and a run draws it only on request
 * (`drive test --png`) or as the evidence of a difference). Media's `captureMedia` takes the screen
 * as it is, with no stored snapshot or test flag deciding what it gets.
 *
 * A screen is committed at one size, so that a change to it is one file to review. The narrow size
 * is played too and held to rules that need no stored screen (`narrowFault`): a snapshot there
 * doubled every review and caught little a rule does not.
 */
import { options } from "./options.ts";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { gridRuleFaults } from "./narrow.ts";
import { e2ePackage } from "./packages.ts";
import {
  resolveScenario,
  snapshotPath,
  type Resolved,
  type ScenarioSet,
  type Step,
} from "./scenario.ts";
import type { Session, Size } from "./session.ts";

export type MediaCapture = {
  size: Size;
  /** The masked, cropped text. */
  actual: string;
  png: string;
};

export type Capture = MediaCapture & {
  /** The stored snapshot, undefined when there is none yet. */
  expected: string | undefined;
  snap: string;
  /** What the narrow check found wrong: nothing an update can accept. */
  fault?: string;
};

export const actualOf = (path: string) => path.replace(/\.(snap|png)$/, ".actual.$1");

/** Whether a run draws a PNG beside every snapshot. */
export const wantsPng = () => !!options.png;

/** How long a snapshot that is not yet the stored one is read again, and how often. */
export const STEADY = { timeout: 4000, poll: 150 };

/**
 * The region's snapshot once the screen has finished drawing it. The settle before it watches the
 * text only, so a style that lands late (a focus colour, a dim) or a redraw after a quiet spell can
 * still be caught half done. It is read again until it is the stored snapshot, or it reads the
 * same twice in a row and `STEADY.timeout` has passed; without a stored one, two alike suffice.
 */
async function steadySnapshot(
  session: Session,
  title: string,
  r: Resolved,
  expected: string | undefined,
): Promise<string> {
  const read = () => session.snapshot(title, r.region, r.mask);
  const start = Date.now();
  let last = await read().catch((err: unknown) => err as Error);
  for (;;) {
    if (last === expected) return last;
    await new Promise((done) => setTimeout(done, STEADY.poll));
    const now = await read().catch((err: unknown) => err as Error);
    const same = typeof now === "string" && now === last;
    last = now;
    if (same && (expected === undefined || Date.now() - start >= STEADY.timeout)) return now;
    if (Date.now() - start >= STEADY.timeout * 2) {
      if (typeof now === "string") return now;
      throw now;
    }
  }
}

/** The scenario's sizes, in order, after the agent's start-up hints have gone. */
async function sizes(session: Session, r: Resolved): Promise<Size[]> {
  await session.waitHintsGone();
  return r.sizes;
}

/** Resizes to `size` and reads the region once it is what `expected` says, or still twice. */
async function read(session: Session, r: Resolved, size: Size, expected?: string) {
  const now = await session.size();
  if (now.cols !== size[0] || now.rows !== size[1]) await session.resize(size[0], size[1]);
  return steadySnapshot(
    session,
    `${r.label}/${r.harness}/${r.name} ${size[0]}x${size[1]}`,
    r,
    expected,
  );
}

type Wait = Extract<Step, { wait: unknown }>;

/**
 * The `wait`s a scenario ends on: what its steps say its last screen shows. They are read from the
 * scenario's own steps when it has any: a child that only waits has left the screen its parent's
 * last `wait` was for. One marked `narrow: false` is left out.
 */
export function endWaits(steps: Step[]): Wait[] {
  const out: Wait[] = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i]!;
    if ("wait" in step) {
      if (step.narrow !== false) out.unshift(step);
    } else if (!("sleep" in step)) break;
  }
  return out;
}

/** How long a `wait` the scenario ends on has to pass again at the narrow size. */
const NARROW_WAIT = 5000;

/**
 * What the screen does not hold at the narrow size, undefined when it holds: its region is on
 * screen, its rules and frame edges run their width (`narrow.ts`), and the `wait`s the scenario
 * ends on pass again. The region is read until it holds or `STEADY.timeout` has passed, since a
 * resize is drawn in more than one frame.
 */
export async function narrowFault(
  session: Session,
  r: Resolved,
  size: Size,
): Promise<string | undefined> {
  const title = `${r.label}/${r.harness}/${r.name} ${size[0]}x${size[1]}`;
  const now = await session.size();
  if (now.cols !== size[0] || now.rows !== size[1]) await session.resize(size[0], size[1]);
  const start = Date.now();
  for (;;) {
    const wrong = await session.cells(title, r.region).then(
      (grid) => gridRuleFaults(grid).join("\n"),
      (err: unknown) => String((err as Error).message ?? err),
    );
    if (!wrong) break;
    if (Date.now() - start >= STEADY.timeout)
      return wrong.startsWith(title) ? wrong : `${title}: ${wrong}`;
    await new Promise((done) => setTimeout(done, STEADY.poll));
  }
  for (const step of endWaits(r.ownSteps.length > 0 ? r.ownSteps : r.steps)) {
    try {
      await session.wait(step.wait, { gone: step.gone, timeout: NARROW_WAIT });
    } catch (err) {
      return `${title}: ${String((err as Error).message ?? err)}`;
    }
  }
  return undefined;
}

/**
 * Checks the narrow size, then resizes through the scenario's sizes and reads the screen at each.
 * The narrow size comes first, as it did when it was a snapshot: the committed screen is the one
 * drawn after coming back from it.
 */
export async function capture(session: Session, r: Resolved): Promise<Capture[]> {
  const out: Capture[] = [];
  const committed = await sizes(session, r);
  if (r.narrow) {
    const fault = await narrowFault(session, r, r.narrow);
    if (fault) {
      const png = actualOf(snapshotPath(r, r.narrow, "png"));
      await session.png(png).catch(() => undefined);
      out.push({ size: r.narrow, actual: "", expected: "", snap: "", png, fault });
    }
  }
  for (const size of committed) {
    const snap = snapshotPath(r, size, "snap");
    const png = snapshotPath(r, size, "png");
    mkdirSync(dirname(snap), { recursive: true });
    const expected = existsSync(snap) ? readFileSync(snap, "utf8") : undefined;
    const actual = await read(session, r, size, updating() ? undefined : expected);
    // Review only: a glyph the rasterizer has no font for (an emoji) must not fail the text.
    if (wantsPng() || (expected !== actual && !updating()))
      await session.png(actualOf(png)).catch(() => undefined);
    out.push({ size, actual, expected, snap, png });
  }
  return out;
}

/**
 * The screen as it is now, for media: no stored snapshot is read or compared, and every size is
 * drawn whatever the run's own flags say. A picture that cannot be had still fails.
 */
export async function captureMedia(
  session: Session,
  r: Resolved,
  stage: string,
): Promise<MediaCapture[]> {
  const out: MediaCapture[] = [];
  for (const size of await sizes(session, r)) {
    const png = join(stage, r.harness, `${r.name}@${size[0]}x${size[1]}.png`);
    const actual = await read(session, r, size);
    await session.png(png);
    out.push({ size, actual, png });
  }
  return out;
}

/**
 * The gate's capture: a scenario known to fail is no screen to compare, so it leaves none. Its
 * steps still played, and its failure is the verdict's; what it drew is not evidence a run reads.
 */
export async function gateCapture(session: Session, r: Resolved): Promise<Capture[]> {
  if (r.expectFail) return [];
  return capture(session, r);
}

export const updating = () => !!options.update;

/** Stores or settles one capture. Returns what is wrong with it, undefined when it passes. */
export function settleCapture(c: Capture): string | undefined {
  if (c.fault) return `${c.fault}\n(this run: ${c.png})`;
  if (updating()) {
    writeFileSync(c.snap, c.actual);
    if (existsSync(actualOf(c.png))) renameSync(actualOf(c.png), c.png);
    rmSync(actualOf(c.snap), { force: true });
    return undefined;
  }
  if (c.expected === c.actual) {
    if (existsSync(actualOf(c.png))) renameSync(actualOf(c.png), c.png);
    rmSync(actualOf(c.snap), { force: true });
    return undefined;
  }
  writeFileSync(actualOf(c.snap), c.actual);
  return c.expected === undefined
    ? `no snapshot at ${c.snap}; accept it with \`drive test --update\``
    : `differs from ${c.snap} (this run: ${actualOf(c.snap)}, ${actualOf(c.png)}); accept with \`drive test --update\``;
}

const snapsUnder = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((f) => f.endsWith(".snap") && !f.endsWith(".actual.snap"))
        .map((f) => join(dir, f))
    : [];

/**
 * The stored snapshots of the sets' packages that no scenario is committed at: a scenario that was
 * renamed or removed, or a size it no longer takes. `sets` hold every scenario of their files, so
 * a filtered run still knows what is claimed.
 */
export function unclaimed(sets: ScenarioSet[]): string[] {
  const claimed = new Set<string>();
  const dirs = new Set<string>();
  for (const set of sets) {
    const pkg = e2ePackage(set.plugin);
    if (!pkg) continue;
    dirs.add(join(pkg.e2e, "__snapshots__", set.harness));
    for (const name of Object.keys(set.scenarios)) {
      const r = resolveScenario(set, name);
      for (const size of r.sizes) claimed.add(snapshotPath(r, size, "snap"));
    }
  }
  return [...dirs].flatMap(snapsUnder).filter((f) => !claimed.has(f));
}

/** Removes the snapshots nothing claims, and the review PNGs beside them; returns what went. */
export function prune(sets: ScenarioSet[]): string[] {
  const gone = unclaimed(sets);
  for (const snap of gone) {
    rmSync(snap);
    rmSync(snap.replace(/\.snap$/, ".png"), { force: true });
  }
  return gone;
}
