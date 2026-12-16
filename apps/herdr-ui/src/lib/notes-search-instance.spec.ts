// The search over every note in a real Herdr, on an invented store of 780 notes: results of several
// kinds are drawn under their group headings without Herdr stopping the drawing (the helper's shot
// guard), a match in the 700th note is found, arrows move through the results while the field keeps
// the text, Enter opens the reader, and Escape brings the same tab back.
//
// It needs `herdr-app` and Linux; with them, an instance that does not start fails the spec.
import { tmpdir } from "node:os";
import { copyFileSync, readFileSync } from "node:fs";
import { READER_PAD } from "../mods/notes/ui.js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
} from "../test/notes-instance.ts";

/** Pixels of the panel's list (left of its scrollbar) that differ between two shots. */
const differs = (a: string, b: string) => {
  const [one, two] = [readShot(a), readShot(b)];
  let count = 0;
  // Below the search field, whose caret blinks while it has the keyboard.
  for (let y = 140; y < 960; y++)
    for (let x = 1230; x < 1560; x++) {
      const [p, q] = [one.rgb(x, y), two.rgb(x, y)];
      if (p[0] !== q[0] || p[1] !== q[1] || p[2] !== q[2]) count++;
    }
  return count;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function store() {
  const notes: Record<string, string> = {};
  const filler = (i: number) => `# Entry ${i}\n\nGravel and orchid, number ${i}.\n`;
  for (let i = 0; i < 700; i++) notes[`journal/day-${String(i).padStart(3, "0")}.md`] = filler(i);
  // A long note, the words in its 28th section, below the section's first lines: the reader opens
  // with that section at the top.
  notes["journal/day-699.md"] = Array.from(
    { length: 40 },
    (_, i) =>
      `## Section ${i}\n\n${"Gravel and orchid.\n\n".repeat(8)}${i === 28 ? "The zeppelin docks late.\n\n" : ""}`,
  ).join("");
  for (let i = 0; i < 30; i++)
    notes[`plans/plan-${i}/HANDOFF.md`] =
      `# Plan ${i}: handoff\n\n${i % 3 ? "Gravel." : "The lantern is lit."}\n`;
  for (let i = 0; i < 20; i++)
    notes[`reports/report-${i}.md`] =
      `# Report ${i}\n\n${i % 2 ? "Orchid." : "A lantern in the fog."}\n`;
  for (let i = 0; i < 12; i++)
    notes[`docfix/fix-${i}.md`] = [
      "---",
      `target: src/part-${i}.ts:${i + 1}`,
      "kind: wrong",
      "status: open",
      "---",
      "",
      i % 2 ? "Says gravel." : "The lantern comment is out of date.",
      "",
    ].join("\n");
  // Section 28 and the sections after it, as a note of its own, with its own word in the first
  // section: the reader of a match in a note's first section is at the note's top.
  notes["journal/section-28.md"] = Array.from(
    { length: 12 },
    (_, i) =>
      `## Section ${i + 28}\n\n${"Gravel and orchid.\n\n".repeat(8)}${i === 0 ? "A quokka naps.\n\n" : ""}`,
  ).join("");
  for (let i = 0; i < 6; i++)
    notes[`ideas/ideas-${i}.md`] = `# Ideas ${i}\n\n### 1. One\n\nThe lantern idea.\n`;
  return notes;
}

describe.skipIf(!canStart)(named("the search across every tab"), () => {
  let h: NotesInstance;

  beforeAll(async () => {
    h = await startNotes({ notes: store() });
    await pause(8000);
  }, 900_000);

  afterAll(() => h?.stop(), 60_000);

  let looks = 0;
  /** The reader window's top, as bright pixels. */
  const reader = () => {
    const at = h.inWindow(0, 0);
    return readShot(h.shot(`search-window-${++looks}`)).ink({
      x: at.x,
      y: at.y,
      width: 420,
      height: 120,
    });
  };

  test("results of several kinds are drawn, and Escape brings the same tab back", async () => {
    // Recent is a virtual list: walking down it scrolls it, and the search must not take that place.
    h.click(h.tab("recent", { recent: null }));
    expect(await h.still(h.list)).not.toBeNull();
    for (let i = 0; i < 16; i++) {
      h.key("-k", "Down");
      await pause(150);
    }
    const walked = await h.still(h.list);
    expect(walked).not.toBeNull();
    const before = h.shot("search-before");
    copyFileSync(before, `${process.env.SHOTS ?? tmpdir()}/search-before.png`);
    h.click(h.search());
    h.key("lantern");
    expect(await h.still(h.list, walked!)).not.toBeNull();
    const during = h.shot("search-results");
    copyFileSync(during, `${process.env.SHOTS ?? tmpdir()}/search-results.png`);
    expect(readFileSync(during).equals(readFileSync(before))).toBe(false);
    expect(h.status().errors).toEqual([]);
    // Arrows walk the results while the field keeps its text.
    const results = h.list();
    h.key("-k", "Down");
    h.key("-k", "Down");
    expect(await h.still(h.list, results)).not.toBeNull();
    copyFileSync(h.shot("search-cursor"), `${process.env.SHOTS ?? tmpdir()}/search-cursor.png`);
    h.key("-k", "Escape");
    let back = 0;
    expect(
      await h.until(() => differs(before, h.shot(`search-back-${++back}`)) === 0, 15_000),
    ).toBe(true);
    const after = h.shot("search-after");
    copyFileSync(after, `${process.env.SHOTS ?? tmpdir()}/search-after.png`);
    // The list as it was, its rows, folds, selection and scroll: but for the scrollbar, which fades.
    expect(differs(before, after)).toBe(0);
  }, 120_000);

  test("Enter opens a result in the reader, at the section that holds the words", async () => {
    const shown = h.list();
    h.click(h.search());
    h.key("lantern");
    expect(await h.still(h.list, shown)).not.toBeNull();
    h.key("-k", "Down");
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length > 0, 10_000)).toBe(true);
    expect(await h.still(reader)).not.toBeNull();
    copyFileSync(h.shot("search-reader"), `${process.env.SHOTS ?? tmpdir()}/search-reader.png`);
  }, 120_000);

  /** The reader's body from its first inked row, for 70 rows: equal for the same words at the top. */
  const body = () => {
    const shot = readShot(h.shot(`search-body-${++looks}`));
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
  const closeReader = async () => {
    if (h.status().overlays.length === 0) return;
    h.click(h.close());
    expect(await h.until(() => h.status().overlays.length === 0, 10_000)).toBe(true);
  };
  const search = async (words: string) => {
    // The field may hold the last query: its clear button is at the right.
    h.click({ x: 1565, y: 118 });
    const cleared = await h.still(h.list);
    expect(cleared).not.toBeNull();
    h.click(h.search());
    h.key(words);
    const found = await h.still(h.list, cleared!);
    expect(found).not.toBeNull();
    return { cleared: cleared!, found: found! };
  };

  test("a word in the 700th note is found, and its row opens the note", async () => {
    await closeReader();
    // What the list is when nothing matches: "No note matches", which is also a change from cleared.
    const nothing = (await search("zzyzx")).found;
    const { cleared, found } = await search("zeppelin");
    expect(found).not.toBe(nothing);
    expect(found).not.toBe(cleared);
    copyFileSync(h.shot("search-700th"), `${process.env.SHOTS ?? tmpdir()}/search-700th.png`);
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length > 0, 10_000)).toBe(true);
    expect(await h.still(reader)).not.toBeNull();
    copyFileSync(
      h.shot("search-700th-reader"),
      `${process.env.SHOTS ?? tmpdir()}/search-700th-reader.png`,
    );
  }, 120_000);

  test("opening a match brings the reader to the section that holds it", async () => {
    // The note opened at its start shows Section 0, which is not what the match opened.
    const opened = await h.still(body, "");
    expect(opened).not.toBeNull();
    // The same sections as a note of their own, opened at its top (see `store`).
    await closeReader();
    await search("quokka");
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length > 0, 10_000)).toBe(true);
    const alone = await h.still(body, "");
    expect(alone).not.toBeNull();
    expect(opened).toBe(alone);
  }, 120_000);
});
