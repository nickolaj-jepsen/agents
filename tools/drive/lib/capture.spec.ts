/**
 * What a screen capture is for decides how it is read. The gate reads the stored snapshot, waits
 * for the screen to settle on it and leaves evidence when it differs; media takes the screen as it
 * is, whatever the run's own flags say, and fails only when the screen or its picture cannot be had.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import type { Resolved, ScenarioSet } from "./scenario.ts";
import type { Session, Size } from "./session.ts";

// A checkout of our own: `snapshotPath` looks the package up under this root.
const root = mkdtempSync(join(tmpdir(), "drive-capture-"));
const snapDir = join(root, "plugins", "fake", "src", "e2e", "__snapshots__", "pi");
mkdirSync(snapDir, { recursive: true });
writeFileSync(join(snapDir, "look@70x24.snap"), "the stored screen");
const previousRoot = process.env.AGENTS_DRIVE_ROOT;
process.env.AGENTS_DRIVE_ROOT = root;

const { actualOf, capture, captureMedia, gateCapture, prune, settleCapture } =
  await import("./check.ts");
const { setOptions } = await import("./options.ts");
const { resolveScenario } = await import("./scenario.ts");

afterAll(() => {
  if (previousRoot === undefined) delete process.env.AGENTS_DRIVE_ROOT;
  else process.env.AGENTS_DRIVE_ROOT = previousRoot;
  rmSync(root, { recursive: true, force: true });
});

const set: ScenarioSet = {
  plugin: "fake",
  harness: "pi",
  scenarios: { look: { size: [70, 24], sizes: [[70, 24]], steps: [] } },
};
const look: Resolved = resolveScenario(set, "look");

/** A session whose screen is `screen`, and which records the pictures drawn of it. */
function session(
  screen: string | ((size: Size) => string),
  png?: (path: string) => void,
  more: Partial<Session> = {},
): Session {
  let size: Size = [70, 24];
  return {
    ...more,
    harness: "pi",
    waitHintsGone: async () => undefined,
    size: async () => ({ cols: size[0], rows: size[1] }),
    resize: async (cols: number, rows: number) => {
      size = [cols, rows];
    },
    snapshot: async () => (typeof screen === "string" ? screen : screen(size)),
    png: async (path: string) => {
      if (png) png(path);
      return path;
    },
  } as unknown as Session;
}

it("captures each media size privately, where a passing gate cannot take its picture", async () => {
  setOptions({ png: false, update: false });
  const [gate] = await capture(session("the stored screen"), look);
  const stage = join(root, "media");
  const captures = await captureMedia(
    session(
      (size) => `screen at ${size.join("x")}`,
      (png) => {
        mkdirSync(join(stage, "pi"), { recursive: true });
        writeFileSync(png, "recording");
        // This runs while the picture is waiting to be cropped.
        expect(settleCapture(gate!)).toBeUndefined();
      },
    ),
    {
      ...look,
      sizes: [
        [70, 24],
        [112, 32],
      ],
    },
    stage,
  );

  expect(captures.map(({ actual, png }) => [actual, png])).toEqual([
    ["screen at 70x24", join(stage, "pi", "look@70x24.png")],
    ["screen at 112x32", join(stage, "pi", "look@112x32.png")],
  ]);
  for (const { png } of captures) expect(readFileSync(png, "utf8")).toBe("recording");
  expect(existsSync(gate!.png)).toBe(false);
  expect(existsSync(actualOf(gate!.png))).toBe(false);
  expect(readFileSync(gate!.snap, "utf8")).toBe("the stored screen");
});

it("fails media capture when there is no picture", async () => {
  setOptions({ png: true, update: false });
  const broken = session("the screen now", () => {
    throw new Error("no picture");
  });
  await expect(captureMedia(broken, look, join(root, "media"))).rejects.toThrow(/no picture/);
});

it("still compares the gate's capture with the stored snapshot, and acceptance stays put", async () => {
  setOptions({ png: false, update: false });
  const compared = await capture(session("the stored screen"), look);
  expect(compared[0]).toMatchObject({ actual: "the stored screen", expected: "the stored screen" });

  // `--update` leaves the reading as it is: accepting is `settleCapture`'s, not the capture's.
  setOptions({ update: true });
  const accepted = await capture(session("anything"), look);
  expect(accepted[0]).toMatchObject({ actual: "anything", expected: "the stored screen" });
});

it("leaves a known failure to the gate without comparing its screen", async () => {
  setOptions({ png: false, update: false });
  const known: Resolved = resolveScenario(
    {
      ...set,
      scenarios: {
        ...set.scenarios,
        known: { size: [70, 24], sizes: [[70, 24]], steps: [], expectFail: "broken until fixed" },
      },
    },
    "known",
  );
  const drawn: string[] = [];
  expect(
    await gateCapture(
      session("the screen now", (p) => drawn.push(p)),
      known,
    ),
  ).toEqual([]);
  // No comparison and no evidence: the gate does not read a known failure's screen.
  expect(drawn).toEqual([]);
});

it("fails a screen whose rule stops short at the narrow size, and no update accepts it", async () => {
  setOptions({ png: false, update: true });
  const wide: Resolved = resolveScenario(
    { ...set, scenarios: { wide: { steps: [{ wait: "Title" }] } } },
    "wide",
  );
  expect(wide.sizes).toEqual([[160, 45]]);
  const waited: unknown[] = [];
  const drawn = (rule: string) =>
    session("the wide screen", undefined, {
      cells: async () => [[...rule].map((char) => ({ char }))] as never,
      wait: async (pattern) => void waited.push(pattern),
    });

  const [fault, stored] = await capture(drawn("─ Title ─────       "), wide);
  expect(settleCapture(fault!)).toMatch(
    /fake\/pi\/wide 70x24: row 1 has a rule that stops 7 short/,
  );
  expect(stored).toMatchObject({ size: [160, 45], actual: "the wide screen" });
  // The screen never held, so what it ends on was not asked for.
  expect(waited).toEqual([]);

  // A screen that holds leaves only its committed size, once the `wait` it ends on passed again.
  expect((await capture(drawn("─ Title ────────────"), wide)).map((c) => c.size)).toEqual([
    [160, 45],
  ]);
  expect(waited).toEqual(["Title"]);
});

it("asks the narrow size for a child's own waits, not the one its parent ended on", async () => {
  setOptions({ png: false, update: true });
  const family: ScenarioSet = {
    ...set,
    scenarios: {
      working: { steps: [{ wait: "Working" }] },
      done: { from: "working", steps: [{ wait: "Done" }] },
      same: { from: "working" },
    },
  };
  const waited: unknown[] = [];
  const held = () =>
    session("the wide screen", undefined, {
      cells: async () => [[...""].map((char) => ({ char }))] as never,
      wait: async (pattern) => void waited.push(pattern),
    });

  // The child waited for the screen to leave what its parent ended on.
  await capture(held(), resolveScenario(family, "done"));
  expect(waited).toEqual(["Done"]);

  // A child with no steps of its own ends where its parent did.
  waited.length = 0;
  await capture(held(), resolveScenario(family, "same"));
  expect(waited).toEqual(["Working"]);
});

it("leaves out a wait the narrow size is not asked for", async () => {
  setOptions({ png: false, update: true });
  const waited: unknown[] = [];
  const toast = resolveScenario(
    {
      ...set,
      scenarios: {
        toast: { steps: [{ wait: "Saved", narrow: false }, { sleep: 1 }, { wait: "Title" }] },
      },
    },
    "toast",
  );
  await capture(
    session("the wide screen", undefined, {
      cells: async () => [[...""].map((char) => ({ char }))] as never,
      wait: async (pattern) => void waited.push(pattern),
    }),
    toast,
  );
  expect(waited).toEqual(["Title"]);
});

it("tests a flow by its steps: nothing to commit, and it has to end on what it checks", async () => {
  const flows: ScenarioSet = {
    ...set,
    scenarios: {
      flow: { test: "steps", steps: [{ press: "Enter" }, { wait: "Saved" }] },
      blind: { test: "steps", steps: [{ press: "Enter" }] },
    },
  };
  const flow = resolveScenario(flows, "flow");
  expect(await capture(session("any screen"), flow)).toEqual([]);
  expect(() => resolveScenario(flows, "blind")).toThrow(/ends on a `wait` or a `run`/);
});

it("prunes the snapshots no scenario is committed at", () => {
  const stale = join(snapDir, "look@112x32.snap");
  const renamed = join(snapDir, "gone@70x24.snap");
  for (const file of [stale, renamed]) writeFileSync(file, "an old screen");
  expect(prune([set]).sort()).toEqual([renamed, stale]);
  expect(existsSync(join(snapDir, "look@70x24.snap"))).toBe(true);
  expect(existsSync(stale)).toBe(false);
});
