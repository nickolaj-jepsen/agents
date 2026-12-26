import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
} from "../test/notes-instance.ts";
import { READER_PAD } from "../mods/notes/ui.ts";

/** A note of many sections, the last of them tall enough to be scrolled to the top of the view. */
const longNote = (count: number) =>
  [
    "# Long note",
    "",
    ...Array.from(
      { length: count },
      (_, i) => `## Part ${i + 1}\n\n${"Words of part. ".repeat(24)}\n`,
    ),
    "## The last part",
    "",
    ...Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of the last part.\n`),
  ].join("\n");
/** The same last part drawn alone, to know what it looks like at the top of the view. */
const ALONE = [
  "## The last part",
  "",
  ...Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of the last part.\n`),
].join("\n");
const SECTIONS = 120;

/** How much of the ink of two renderings differs: 0 for the same, near 1 for other words. */
const unlike = (a: string, b: string) => {
  let both = 0;
  let apart = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] === "1";
    const y = b[i] === "1";
    if (x || y) both++;
    if (x !== y) apart++;
  }
  return both ? apart / both : 1;
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!canStart)(named("the reader's contents panel"), () => {
  let h: NotesInstance;
  let shots = 0;

  beforeAll(async () => {
    h = await startNotes({
      notes: {
        "plans/x/HANDOFF.md": "# Handoff\n\nWords.\n",
        "plans/x/PROGRESS.md": "# Progress\n\n## Done\n\nWords.\n",
      },
    });
    // Newest first in Reports: long (row 0), alone (row 1).
    await pause(50);
    h.writeNote("reports/alone.md", ALONE);
    await pause(50);
    h.writeNote("reports/long.md", longNote(SECTIONS));
  }, 900_000);
  afterAll(() => h?.stop(), 60_000);

  const overlays = () => h.status().overlays;
  /** A box of a new shot as its lit pixels, the panel's dim words included. */
  const dimInk = (box: { x: number; y: number; width: number; height: number }) => {
    const shot = readShot(h.shot(`contents-${++shots}`));
    let marks = "";
    for (let y = box.y; y < box.y + box.height; y++)
      for (let x = box.x; x < box.x + box.width; x++) marks += shot.light(x, y) > 70 ? "1" : "0";
    return marks;
  };
  /** The body's top as rows of bright pixels, from the first row that has any: equal for equal words. */
  const top = () => {
    const png = h.shot(`contents-${++shots}`);
    const shot = readShot(png);
    // From the body's own top edge: a section scrolled to the top has no padding above it.
    const at = h.inWindow(0, -READER_PAD.y);
    const rows: string[] = [];
    for (let y = 0; y < 260; y++) {
      let row = "";
      for (let x = 0; x < 300; x++) row += shot.light(at.x + x, at.y + y) > 128 ? "1" : "0";
      rows.push(row);
    }
    const first = rows.findIndex((row) => row.includes("1"));
    return first < 0 ? "" : rows.slice(first, first + 70).join("\n");
  };

  test("pressing a note in Files opens it in the reader", async () => {
    expect(await h.showTab("files")).toBe(true);
    // The newest folder first: reports, then plans, which only leads to x and is one row with it.
    // Down to it and Enter, then its first note, which opens. The keys walk the tree as it is
    // drawn: each step waits for the folder it opened.
    for (const downs of [2]) {
      const drawn = h.list();
      for (let i = 0; i < downs; i++) h.key("-k", "Down");
      h.key("-k", "Return");
      expect(await h.still(h.list, drawn)).not.toBeNull();
    }
    h.key("-k", "Down");
    h.key("-k", "Return");
    expect(await h.until(() => overlays().length === 1, 10_000)).toBe(true);
    expect(overlays()).toEqual(["notes"]);
    expect(h.status().errors).toEqual([]);
  });

  test("a plan's other notes are listed in the panel, and one opens in the same reader", async () => {
    const o = h.spot() ?? { x: h.window.x + 1, y: h.window.y + 1 };
    // The reader drawn whole, its panel and its text, before a row of the panel is pressed.
    const panel = () => dimInk({ x: o.x, y: o.y + 40, width: 220, height: 120 });
    expect(await h.still(() => (panel().includes("1") ? panel() : ""), "")).not.toBeNull();
    const before = await h.still(top, "");
    expect(before).not.toBeNull();
    // Under the header (40) and the panel's padding (8): a heading (24 and 6 above) and its rows
    // of 28, the handoff first and the progress log second.
    h.click({ x: o.x + 100, y: o.y + 40 + 8 + 6 + 24 + 28 + 14 });
    expect(await h.until(() => top() !== before, 10_000)).toBe(true);
    expect(overlays()).toEqual(["notes"]);
    expect(h.status().errors).toEqual([]);
  });

  test("the last heading of a long note is brought to the top of the view from the panel", async () => {
    expect(await h.showTab("reports")).toBe(true);
    const before = top();
    h.click(h.row(1));
    // Settled: drawn the same twice in a row, and not what the window showed before.
    let last = "";
    const alone = await h.until(() => {
      const now = top();
      const still = now !== "" && now === last && now !== before;
      last = now;
      return still ? now : "";
    }, 15_000);
    expect(alone).not.toBe("");
    const opened = Date.now();
    h.click(h.row(0));
    expect(await h.until(() => top() !== alone, 15_000)).toBe(true);
    // 122 sections, each its own view of Markdown: drawn within seconds, polling included.
    expect(Date.now() - opened).toBeLessThan(8000);
    const o = h.spot() ?? { x: h.window.x + 2, y: h.window.y + 2 };
    // The panel lists every heading and scrolls: wheel to its end, where the last one is.
    const inside = { x: o.x + 100, y: o.y + 300 };
    const list = () => dimInk({ x: o.x, y: o.y + 300, width: 220, height: 300 });
    const unscrolled = list();
    h.sh("wheel", String(inside.x), String(inside.y), "80");
    expect(await h.still(list, unscrolled)).not.toBeNull();
    // The row above the last one is Part 120: it is brought to the top, and that is not the last part.
    h.click({ x: o.x + 100, y: o.y + h.window.height - 8 - 14 - 29 });
    let beside = 1;
    expect(
      await h.until(() => ((beside = unlike(top(), alone)), beside > 0.5 && top() !== ""), 15_000),
    ).toBe(true);
    expect(await h.still(top, alone)).not.toBeNull();
    h.click({ x: o.x + 100, y: o.y + h.window.height - 8 - 14 });
    let ratio = 1;
    const reached = await h.until(() => ((ratio = unlike(top(), alone)), ratio < 0.2), 15_000);
    expect(reached).toBe(true);
    expect(h.status().errors).toEqual([]);
  }, 90_000);
});
