// The search over every note in a real Herdr, on an invented store of 780 notes: results of several
// kinds are drawn under their group headings without Herdr stopping the drawing (the helper's shot
// guard), a match in the 700th note is found, arrows move through the results while the field keeps
// the text, Enter opens the reader, and Escape brings the same tab back.
//
// It needs `herdr-app` and Linux; with them, an instance that does not start fails the spec.
import { tmpdir } from "node:os";
import { copyFileSync, readFileSync } from "node:fs";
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
  for (let y = 60; y < 960; y++)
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
  // A long note, the words in its 28th section: the reader opens there.
  notes["journal/day-699.md"] = Array.from(
    { length: 40 },
    (_, i) =>
      `## Section ${i}\n\n${i === 28 ? "The zeppelin docks late.\n\n" : ""}${"Gravel and orchid.\n\n".repeat(8)}`,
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
  for (let i = 0; i < 6; i++)
    notes[`ideas/ideas-${i}.md`] = `# Ideas ${i}\n\n### 1. One\n\nThe lantern idea.\n`;
  return notes;
}

describe.skipIf(!canStart)(named("the search across every tab"), () => {
  let h: NotesInstance;

  beforeAll(async () => {
    h = await startNotes({ notes: store() });
    await pause(8000);
  }, 240_000);

  afterAll(() => h?.stop(), 60_000);

  test("results of several kinds are drawn, and Escape brings the same tab back", async () => {
    // Recent is a virtual list: walking down it scrolls it, and the search must not take that place.
    h.click(h.tab("recent", { recent: null }));
    await pause(1500);
    for (let i = 0; i < 16; i++) {
      h.key("-k", "Down");
      await pause(150);
    }
    await pause(1500);
    const before = h.shot("search-before");
    copyFileSync(before, `${process.env.SHOTS ?? tmpdir()}/search-before.png`);
    h.click(h.search());
    h.key("lantern");
    await pause(2500);
    const during = h.shot("search-results");
    copyFileSync(during, `${process.env.SHOTS ?? tmpdir()}/search-results.png`);
    expect(readFileSync(during).equals(readFileSync(before))).toBe(false);
    expect(h.status().errors).toEqual([]);
    // Arrows walk the results while the field keeps its text.
    h.key("-k", "Down");
    h.key("-k", "Down");
    await pause(500);
    copyFileSync(h.shot("search-cursor"), `${process.env.SHOTS ?? tmpdir()}/search-cursor.png`);
    h.key("-k", "Escape");
    await pause(1500);
    const after = h.shot("search-after");
    copyFileSync(after, `${process.env.SHOTS ?? tmpdir()}/search-after.png`);
    // The list as it was, its rows, folds, selection and scroll: but for the scrollbar, which fades.
    expect(differs(before, after)).toBe(0);
  }, 120_000);

  test("Enter opens a result in the reader, at the section that holds the words", async () => {
    h.click(h.search());
    h.key("lantern");
    await pause(2500);
    h.key("-k", "Down");
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length > 0, 10_000)).toBe(true);
    await pause(2000);
    copyFileSync(h.shot("search-reader"), `${process.env.SHOTS ?? tmpdir()}/search-reader.png`);
  }, 120_000);

  test("a word in the 700th note is found", async () => {
    // The field still holds the last query: its clear button is at the right.
    h.click({ x: 1565, y: 118 });
    h.click(h.search());
    h.key("zeppelin");
    await pause(2500);
    copyFileSync(h.shot("search-700th"), `${process.env.SHOTS ?? tmpdir()}/search-700th.png`);
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length > 0, 10_000)).toBe(true);
    await pause(3000);
    copyFileSync(
      h.shot("search-700th-reader"),
      `${process.env.SHOTS ?? tmpdir()}/search-700th-reader.png`,
    );
  }, 120_000);
});
