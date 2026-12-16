import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
} from "../test/notes-instance.ts";
import {
  contentsPlace,
  frontLines,
  headingsOf,
  MAX_HEADINGS,
  mustRefit,
  nearby,
  nameOf,
  readerBox,
  sectionIndex,
  sectionsOf,
  siblingsOf,
  windowKey,
} from "../mods/notes/readers/contents.pure.js";
import { progressArrange } from "../mods/notes/readers/plan.pure.js";
import { openable } from "../mods/notes/readers/links.pure.js";
import { outlineOf } from "../mods/notes/readers/outline.pure.js";
import { contents, toggleContents } from "../mods/notes/reader-state.js";

// The reader's contents panel and its window, without Herdr: what the headings of a note are, the
// sections it is cut into, which notes sit beside it, where the panel lies, and how big the window
// is. What a press on the panel does is the last describe, in a real Herdr.

const texts = (text: string) => headingsOf(text).map((h) => h.text);

test("headings inside code fences, backtick or tilde, are not headings", () => {
  const text = [
    "# Real",
    "```sh",
    "# a comment, not a heading",
    "```",
    "~~~",
    "## also code",
    "~~~",
    "````md",
    "```",
    "# still code: the short fence does not close the long one",
    "```",
    "````",
    "## After",
    "",
  ].join("\n");
  expect(texts(text)).toEqual(["Real", "After"]);
  // A fence never closed holds the rest of the note.
  expect(texts("# A\n```\n# B\n")).toEqual(["A"]);
  // A tilde fence is not closed by backticks.
  expect(texts("~~~\n```\n# B\n~~~\n# C\n")).toEqual(["C"]);
});

test("a heading is a line of # and a space; front matter is not read", () => {
  expect(texts("#hashtag\n####### seven\n# One #\n##\n")).toEqual(["One", ""]);
  expect(texts("---\ntitle: x\n# not a heading\n---\n# Head\n")).toEqual(["Head"]);
  expect(headingsOf("# A\n## B\n### C").map((h) => h.level)).toEqual([1, 2, 3]);
});

test("Markdown inside a heading shows as the words it makes", () => {
  expect(
    texts(
      "# The `store` and **bold** *it* [a link](http://x.y) ![img](a.png)\n## snake_case_name and _em_ ~~gone~~\n",
    ),
  ).toEqual(["The store and bold it a link img", "snake_case_name and em gone"]);
});

test("two headings with the same words get different ids, in order", () => {
  const found = headingsOf("# Setup\n## Notes\n# Setup\n# Setup\n");
  expect(found.map((h) => h.id)).toEqual(["setup", "notes", "setup-1", "setup-2"]);
  expect(new Set(found.map((h) => h.id)).size).toBe(4);
});

test("sections cut the note at its headings and join back into it", () => {
  const text = "Intro words.\n\n# One\nbody\n\n```\n# code\n```\n## Two\nmore\n";
  const sections = sectionsOf(text);
  expect(sections.map((s) => s.id)).toEqual([null, "one", "two"]);
  expect(sections.map((s) => s.text).join("")).toBe(text);
  expect(sections[1]?.text).toContain("# code");
  expect(sectionIndex(sections, "two")).toBe(2);
  // Nothing before the first heading, nothing blank drawn for it.
  expect(sectionsOf("\n\n# A\nx\n").map((s) => s.id)).toEqual([null, "a"].slice(1));
  expect(sectionsOf("# A\nx\n")[0]?.offset).toBe(0);
});

describe("the contents panel lists at most 40 notes of a folder", () => {
  const list = (n: number, open: number) =>
    Array.from({ length: n }, (_, i) => ({ label: `n${i}`, current: i === open }));
  const labels = (r: { rows: { label: string }[] }) => r.rows.map((x) => x.label);

  test("the open note first, in the middle, last", () => {
    const first = nearby(list(700, 0));
    expect(first.rows).toHaveLength(40);
    expect(labels(first)[0]).toBe("n0");
    expect(first.more).toBe(660);
    const middle = nearby(list(700, 350));
    expect(labels(middle)[0]).toBe("n330");
    expect(labels(middle)).toContain("n350");
    expect(labels(middle).at(-1)).toBe("n369");
    const last = nearby(list(700, 699));
    expect(labels(last)[0]).toBe("n660");
    expect(labels(last).at(-1)).toBe("n699");
  });

  test("40 and 41 notes are all listed: a row for one more would take the same space", () => {
    expect(nearby(list(40, 5))).toMatchObject({ more: 0 });
    expect(nearby(list(41, 5)).rows).toHaveLength(41);
    expect(nearby(list(41, 5)).more).toBe(0);
    expect(nearby(list(42, 5))).toMatchObject({ more: 2 });
  });
});

type N = { id: string; name: string; title?: string };
const note = (name: string, title?: string): N => ({ id: `store:${name}`, name, title });

test("a plan's other notes, its notes/ folder included, are its siblings; a lone report has none", () => {
  const plan = note("x/PLAN.md");
  const groups = [
    {
      label: "plans",
      notes: [
        note("x/notes/probes.md"),
        plan,
        note("x/PROGRESS.md"),
        note("x/HANDOFF.md"),
        note("y/HANDOFF.md"),
        note("a.md"),
        note("b.md"),
      ],
    },
  ];
  const set = siblingsOf(groups, plan);
  expect(set.map((s) => s.label)).toEqual(["HANDOFF", "PROGRESS", "PLAN", "notes/probes"]);
  expect(set.filter((s) => s.current).map((s) => s.note.id)).toEqual([plan.id]);
  expect(siblingsOf(groups, groups[0]!.notes[5]!)).toEqual([]);
  expect(siblingsOf([], plan)).toEqual([]);
  // The catalogue's title wins over the name.
  const titled = [{ label: "plans", notes: [note("x/HANDOFF.md", "Retry plan"), plan] }];
  expect(siblingsOf(titled, plan)[0]?.label).toBe("Retry plan");
  expect(nameOf(note("a/b.md", "T"))).toBe("T");
  expect(nameOf(note("a/b.md"))).toBe("b");
});

test("the panel is beside the text when both fit, over it when they don't, and gone when closed", () => {
  expect(contentsPlace(788, true)).toBe("beside");
  expect(contentsPlace(500, true)).toBe("over");
  expect(contentsPlace(1000, false)).toBe("none");
});

test("each mode keeps its own contents state: open floating, closed docked", () => {
  expect(contents).toEqual({ floating: true, docked: false });
  toggleContents("docked");
  expect(contents).toEqual({ floating: true, docked: true });
  toggleContents("floating");
  expect(contents).toEqual({ floating: false, docked: true });
  toggleContents("docked");
  toggleContents("floating");
  expect(contents).toEqual({ floating: true, docked: false });
});

test("the window is sized from the terminal area the app's window really leaves", () => {
  // 1480 wide: 16 of padding, the 268 sidebar and the 368 panel, 8 gaps between: 812 left.
  expect(readerBox({ width: 1480, height: 920 })).toEqual({
    x: 296,
    y: 66,
    width: 788,
    height: 653,
  });
  // 1943 wide leaves 1275; the reader stops at 1100 and is centred over it.
  expect(readerBox({ width: 1943, height: 1080 })).toEqual({
    x: 372,
    y: 66,
    width: 1100,
    height: 781,
  });
  // A window too small for the layout still gives a box on screen.
  const tiny = readerBox({ width: 700, height: 400 });
  expect(tiny.x).toBeGreaterThanOrEqual(0);
  expect(tiny.x + tiny.width).toBeLessThanOrEqual(700);
  expect(tiny.y + tiny.height).toBeLessThanOrEqual(400);
  // A panel dragged wider leaves less.
  expect(readerBox({ width: 1480, height: 920 }, { panel: 500 }).width).toBe(656);
});

test("a window remembered by Herdr is only reused at the size it was made for", () => {
  expect(windowKey("notes-reader", { width: 1480, height: 920 })).toBe("notes-reader-1480x920");
  expect(windowKey("notes-reader", { width: 1000, height: 700 })).not.toBe(
    windowKey("notes-reader", { width: 1480, height: 920 }),
  );
  const placed = { width: 1480, height: 920 };
  expect(mustRefit(placed, { width: 1480, height: 920 }, 5000)).toBe(false);
  // Shrinking passes through sizes: wait until the size holds still.
  expect(mustRefit(placed, { width: 1200, height: 920 }, 100)).toBe(false);
  expect(mustRefit(placed, { width: 1200, height: 920 }, 600)).toBe(true);
  expect(mustRefit(placed, null, 600)).toBe(false);
});

// ---- in a real Herdr ----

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

import { READER_PAD } from "../mods/notes/ui.js";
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

describe("a note built to be slow", () => {
  // Each was seconds before: a heading's words are cut first, and nothing scans a line twice.
  const took = (text: string) => {
    const from = performance.now();
    const out = outlineOf(text);
    return { ms: performance.now() - from, out };
  };
  test.each([
    ["a heading of 64 KB of opening brackets", `# ${"[".repeat(64_000)}\n`],
    ["a heading of 64 KB of angle brackets", `# ${"<".repeat(64_000)}\n`],
    ["a heading of 64 KB of blanks", `# a${" ".repeat(64_000)}x\n`],
    ["a note of nothing but headings", "# h\n".repeat(65_000)],
  ])("%s is outlined at once", (_name, text) => {
    const { ms, out } = took(text);
    expect(ms).toBeLessThan(400);
    expect(out.sections.map((s) => s.text).join("")).toBe(text);
  });

  test("a heading's words are cut at 200 characters and the headings at a number", () => {
    expect(headingsOf(`# ${"w".repeat(5000)}\n`)[0]?.text).toHaveLength(200);
    const many = headingsOf("## x\n".repeat(MAX_HEADINGS + 50));
    expect(many).toHaveLength(MAX_HEADINGS);
  });

  test("a closing run of # and the level are read as before", () => {
    const found = headingsOf("# a #\n## b ##  \n####### no\n#no\n   ### c\n#\n# ###\n");
    expect(found.map((h) => [h.level, h.text])).toEqual([
      [1, "a"],
      [2, "b"],
      [3, "c"],
      [1, ""],
      [1, "###"],
    ]);
  });
});

test("a click in a note follows web and mail links only", () => {
  for (const url of [
    "https://example.org/a",
    "HTTP://example.org",
    "mailto:a@b.dk",
    " https://x.dk",
  ])
    expect(openable(url)).toBe(true);
  for (const url of [
    "file:///home/u/x.desktop",
    "vscode://x",
    "smb://h/s",
    "javascript:alert(1)",
    "#heading",
    "../b.md",
    "",
  ])
    expect(openable(url)).toBe(false);
});

describe("front matter", () => {
  const memory =
    "---\nname: harbour\ndescription: the pier lights\ntype: project\n---\n\nThe words.\n\n## Part\n\nMore.\n";
  test("is a section of its own, with no heading, and the sections are still the note", () => {
    const sections = sectionsOf(memory);
    expect(sections.map((s) => s.id)).toEqual([null, null, "part"]);
    expect(sections[0].text.startsWith("---\nname: harbour")).toBe(true);
    expect(sections.map((s) => s.text).join("")).toBe(memory);
    expect(sections.every((s) => s.offset === memory.indexOf(s.text))).toBe(true);
    expect(headingsOf(memory).map((h) => h.text)).toEqual(["Part"]);
  });

  test("its lines come out without the dashes, and only for a section that is nothing else", () => {
    const [front, body] = sectionsOf(memory);
    expect(frontLines(front.text)).toEqual([
      "name: harbour",
      "description: the pier lights",
      "type: project",
    ]);
    expect(frontLines(body.text)).toBeNull();
    expect(frontLines("# Title\n\nwords\n")).toBeNull();
  });

  test("a note that is only front matter, or has a heading straight after it, is cut the same", () => {
    expect(sectionsOf("---\na: b\n---\n").map((s) => s.id)).toEqual([null]);
    expect(sectionsOf("---\na: b\n---\n# T\n").map((s) => s.id)).toEqual([null, "t"]);
  });
});

describe("a PROGRESS.md's own words", () => {
  const progress = [
    "---",
    "kind: log",
    "---",
    "",
    "# Progress: harbour",
    "",
    "Opening words of the file.",
    "",
    "## Items",
    "",
    "| ID | Status |",
    "| --- | --- |",
    "| 1 | done |",
    "",
    "### A note under the table",
    "",
    "Shown with the table.",
    "",
    "## For the owner",
    "",
    "- Q1 May it go?",
    "  Its mooring is loose.",
    "- The harbour master is away until Friday.",
    "",
    "## Rulings",
    "",
    "The pier stays.",
    "",
    "## Surprises",
    "",
    "## Log",
    "",
    "Found a leak.",
    "",
  ].join("\n");

  test("follow the status page, without the sections the page shows", () => {
    const { sections, headings } = outlineOf(progress, progressArrange);
    expect(sections[0]).toMatchObject({ page: true, text: "" });
    expect(sections.slice(1).map((s) => s.id)).toEqual([
      null,
      "progress-harbour",
      "a-note-under-the-table",
      "for-the-owner",
      "rulings",
      "log",
    ]);
    expect(headings.map((h) => h.text)).toEqual([
      "Progress: harbour",
      "A note under the table",
      "For the owner",
      "Rulings",
      "Log",
    ]);
    const words = sections.map((s) => s.text).join("");
    expect(words).toContain("The pier stays.");
    expect(words).toContain("Found a leak.");
    expect(words).not.toContain("May it go?");
    expect(words).not.toContain("| 1 | done |");
    // What the page has no place for is in the words that follow it.
    expect(words).toContain("Shown with the table.");
    expect(words).toContain("The harbour master is away until Friday.");
    expect(words).not.toContain("Its mooring is loose.");
  });

  test("a section the page can't read stays as it is written", () => {
    const { sections } = outlineOf(
      "# Progress: pier\n\n## Items\n\nTwo planks left, no table yet.\n\n## For the owner\n\nNothing is open.\n",
      progressArrange,
    );
    const words = sections.map((s) => s.text).join("");
    expect(words).toContain("Two planks left, no table yet.");
    expect(words).toContain("Nothing is open.");
  });

  test("a 60 KB file is arranged in a few milliseconds", () => {
    const big = `${progress}${"## Day\n\nA line of the log, said slowly.\n\n".repeat(1500)}`;
    expect(big.length).toBeGreaterThan(60_000);
    const from = performance.now();
    const { sections } = outlineOf(big, progressArrange);
    expect(performance.now() - from).toBeLessThan(100);
    expect(sections.length).toBeGreaterThan(1500);
  });
});
