// The Notes tab on a store the size of the largest real ones, in a real Herdr: every tab and a
// reader of each kind is drawn without Herdr stopping the drawing. Herdr stops a `render` that runs
// past about 50 ms and keeps the last picture under a strip ("This view could not be re-rendered");
// `app status` still says `errors: []`, so the helper's guard looks for the strip in each shot.
//
// The store is invented, shaped like the owner's: about 800 notes, 60 plans with steps and owner
// questions (one table of 72 steps), 12 idea files of 10 KB, 10 reports of 40 KB with 60 sources,
// 69 doc fixes, and loose notes.
//
// It needs `herdr-app` and Linux (`src/test/notes-instance.ts`); with them, an instance that does
// not start fails the spec rather than skipping it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { serialize } from "@agents/docfix/docfix.ts";
import {
  canStart,
  named,
  readShot,
  startNotes,
  stripIn,
  type NotesInstance,
} from "../test/notes-instance.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const words = (n: number, seed: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      ["lantern", "harbour", "gravel", "orchid", "copper", "meadow", "signal", "tundra"][
        (i * 7 + seed) % 8
      ],
  ).join(" ");

const PLANS = 60;
/** Every fifth plan has a parked step: waiting on the owner. */
const WAITING = PLANS / 5;
const DISMISSED = 13;
const FIXES = 69;

function plan(i: number): Record<string, string> {
  const steps = i === 0 ? 72 : 8 + (i % 13);
  const rows = Array.from({ length: steps }, (_, s) => {
    const status = s < steps / 2 ? "done" : s === steps - 1 && i % 5 === 0 ? "parked" : "todo";
    return `| S${s + 1} | ${status} | \`${(s * 7919 + i).toString(16)}\` | ${words(6, s)} |`;
  });
  const progress = [
    `# Progress: plan ${i}`,
    "",
    "## Items",
    "",
    "| ID | Status | Commits | Findings |",
    "|---|---|---|---|",
    ...rows,
    "",
    "## For the owner",
    "",
    ...Array.from({ length: 3 }, (_, q) => `- Q${q + 1} (2026-12-0${q + 1}) ${words(14, q + i)}?`),
    "",
    "## Surprises",
    "",
    words(80, i),
    "",
  ].join("\n");
  const handoff = [
    `# Plan ${i}: handoff`,
    "",
    ...Array.from(
      { length: steps },
      (_, s) => `### S${s + 1} ${words(4, s + i)}\n\n${words(40, s)}\n`,
    ),
  ].join("\n");
  const out: Record<string, string> = {
    [`plans/plan-${i}/PROGRESS.md`]: progress,
    [`plans/plan-${i}/HANDOFF.md`]: handoff,
  };
  for (let n = 0; n < 6; n++)
    out[`plans/plan-${i}/notes/note-${n}.md`] =
      `# Note ${n} of plan ${i}\n\n${words(120, n + i)}\n`;
  return out;
}

function idea(i: number) {
  const items: string[] = [];
  for (let n = 1; items.join("\n").length < 10_000; n++)
    items.push(
      [
        `### ${n}. ${words(5, n + i)}`,
        "",
        words(40, n),
        "",
        `- Evidence: ${words(12, n)}`,
        `- Layer: the runner · Fix: ${words(6, n)}`,
        `- Size: ${["S", "M", "L"][n % 3]} · Next: build`,
        ...(n % 4 === 0 ? [`- Status: picked 2026-11-0${(n % 9) + 1}`] : []),
        "",
      ].join("\n"),
    );
  return `# Ideas ${i} (from a review)\n\n${items.join("\n")}`;
}

function report(i: number) {
  const sections: string[] = [];
  for (let n = 1; sections.join("\n").length < 40_000; n++)
    sections.push(`## Part ${n}\n\n${words(60, n + i)} [${n}]\n\n${words(90, n)}\n`);
  return `# Report ${i}\n\n${words(30, i)}\n\n${sections.join("\n")}\n[1]: https://example.org/${i}\n`;
}

const source = (i: number, n: number) =>
  [
    `# Source ${n} of topic ${i}`,
    "",
    "## Question",
    words(20, n),
    "",
    "### Cited Findings",
    `- ${words(30, n + i)}`,
    "",
    "### Takeaway",
    words(40, n),
    "",
    "### Gaps",
    `- ${words(15, i)}`,
    "",
  ].join("\n");

const NOW = "2026-12-14T10:00:00.000Z";
const fix = (i: number) =>
  serialize({
    id: `fix-${i}`,
    target: `docs/page-${i % 23}.md`,
    kind: ["wrong", "missing", "stale"][i % 3] as "wrong",
    claim: `${words(30, i)}.`,
    status: i < DISMISSED ? "dismissed" : "open",
    created: NOW,
    updated: NOW,
    dismissed: i < DISMISSED ? NOW : "",
    sessions: [`claude:${i}`],
    evidence: [{ at: NOW, session: `claude:${i}`, text: words(25, i) }],
  });

function scaleStore() {
  const notes: Record<string, string> = {};
  for (let i = 0; i < PLANS; i++) Object.assign(notes, plan(i));
  for (let i = 0; i < 12; i++) notes[`ideas/ideas-${i}.md`] = idea(i);
  for (let i = 0; i < 10; i++) {
    notes[`research_notes/topic-${i}.md`] = report(i);
    for (let n = 0; n < 6; n++) notes[`research_notes/topic-${i}/source-${n}.md`] = source(i, n);
  }
  for (let i = 0; i < FIXES; i++) notes[`docfix/fix-${i}.md`] = fix(i);
  for (let i = 0; i < 10; i++) notes[`findings/finding-${i}.md`] = idea(100 + i).slice(0, 3000);
  for (let i = 0; Object.keys(notes).length < 800; i++)
    notes[`journal/${2026 - (i % 3)}/day-${i}.md`] = `# Day ${i}\n\n${words(150, i)}\n`;
  // A folder of 700 notes side by side, written last: Recent's first row, whose reader lists them all.
  for (let i = 0; i < 700; i++)
    notes[`days/day-${String(i).padStart(3, "0")}.md`] = `# Day ${i}\n\n${words(20, i)}\n`;
  return notes;
}

describe.skipIf(!canStart)(named("the Notes tab on a store of 1,500 notes"), () => {
  let h: NotesInstance;
  /** What the tabs show after their labels, which moves the tabs to their right. */
  const badges = { plans: WAITING, fixes: FIXES - DISMISSED };
  const enter = () => h.key("-k", "Return");
  const down = (n = 1) => {
    for (let i = 0; i < n; i++) h.key("-k", "Down");
  };

  beforeAll(async () => {
    h = await startNotes({ notes: scaleStore() });
    // The catalogue reads the store a few notes at a time; its first pass is over in seconds.
    await pause(8000);
  }, 900_000);

  afterAll(() => h?.stop(), 60_000);

  // Each list twice: the first look works out what it needs from every note, the second is a redraw.
  test.each(["plans", "reports", "ideas", "fixes", "files", "recent"])(
    "the %s tab is drawn, and drawn again",
    async (id) => {
      h.click(h.tab(id, badges));
      await pause(1500);
      expect(h.shot(`scale-${id}`)).toBeTruthy();
      h.click(h.tab(id, badges));
      await pause(1000);
      expect(h.shot(`scale-${id}-again`)).toBeTruthy();
    },
    60_000,
  );

  // What each kind's reader drew, by its top left: a case of another kind must not have drawn it.
  const drawn = new Map<string, string>();
  let looks = 0;
  /** The open reader's top left as bright pixels. */
  const window = () => {
    return readShot(h.shot(`scale-window-${++looks}`)).ink({
      x: h.window.x,
      y: h.window.y,
      width: 700,
      height: 300,
    });
  };

  test.each([
    ["plan", "plans", 2],
    ["report", "reports", 1],
    ["idea", "ideas", 1],
    ["fix", "fixes", 1],
    ["folder", "recent", 1],
  ] as const)(
    "a %s opens in the reader",
    async (kind, tab, steps) => {
      // The reader of the case before would satisfy every look below: it is closed first.
      if (h.status().overlays.length > 0) {
        h.click(h.close());
        expect(await h.until(() => h.status().overlays.length === 0, 10_000)).toBe(true);
      }
      h.click(h.tab(tab, badges));
      await pause(500);
      down(steps);
      enter();
      expect(await h.until(() => h.status().overlays.length > 0, 10_000)).toBe(true);
      const seen = await h.still(window);
      expect(seen).not.toBeNull();
      expect(seen).toContain("1");
      // A reader of this kind draws what no other kind's reader drew.
      for (const [other, ink] of drawn)
        expect(seen === ink, `${kind} drew what ${other} did`).toBe(false);
      drawn.set(kind, seen!);
      expect(h.shot(`scale-reader-${kind}`)).toBeTruthy();
    },
    60_000,
  );
});

describe.skipIf(!canStart)(named("the guard over Herdr's strip"), () => {
  test("a view Herdr stopped drawing fails the spec", async () => {
    const h = await startNotes();
    try {
      // A mod of the instance that takes 100 ms to draw, from its second draw on: Herdr reloads it.
      const mod = join(h.base, "home", ".config", "herdr-app", "mods", "nested-header", "main.js");
      writeFileSync(
        mod,
        [
          'import { View, div } from "gpui-kit";',
          "export default class Slow extends View {",
          "  init(_props, cx) { this.n = 0; cx.timer.every(300, (cx) => { this.n += 1; cx.notify(); }); }",
          "  render() { if (this.n > 1) { const end = Date.now() + 100; while (Date.now() < end); } return div().child(String(this.n)); }",
          "}",
        ].join("\n"),
      );
      const seen = await h.until(() => stripIn(h.rawShot("slow")), 20_000);
      expect(seen).toBeTruthy();
      expect(() => h.shot("slow-guarded")).toThrow(/stopped drawing a view/);
    } finally {
      expect(() => h.stop()).toThrow(/stopped drawing a view/);
    }
  }, 900_000);
});
