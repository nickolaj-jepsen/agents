import { expect, test } from "vitest";
import {
  contentsPlace,
  headingsOf,
  mustRefit,
  nameOf,
  readerBox,
  sectionIndex,
  sectionsOf,
  siblingsOf,
  windowKey,
} from "../mods/notes/readers/contents.pure.js";
import { contents, toggleContents } from "../mods/notes/reader-state.js";

// The reader's contents panel and its window, without Herdr: what the headings of a note are, the
// sections it is cut into, which notes sit beside it, where the panel lies, and how big the window
// is. What a press on the panel does in a real Herdr is `notes-contents-instance.spec.ts`.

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

type N = { id: string; name: string; title?: string };
const note = (name: string, title?: string): N => ({ id: `store:${name}`, name, title });

test("a plan's other notes, its notes/ folder included, are its siblings; a lone report has none", () => {
  const plan = note("plans/x/PLAN.md");
  const groups = [
    {
      notes: [
        note("plans/x/notes/probes.md"),
        plan,
        note("plans/x/PROGRESS.md"),
        note("plans/x/HANDOFF.md"),
        note("plans/y/HANDOFF.md"),
        note("reports/a.md"),
        note("reports/b.md"),
      ],
    },
  ];
  const set = siblingsOf(groups, plan);
  expect(set.map((s) => s.label)).toEqual(["HANDOFF", "PROGRESS", "PLAN", "notes/probes"]);
  expect(set.filter((s) => s.current).map((s) => s.note.id)).toEqual([plan.id]);
  expect(siblingsOf(groups, groups[0]!.notes[5]!)).toEqual([]);
  expect(siblingsOf([], plan)).toEqual([]);
  // The catalogue's title wins over the name.
  const titled = [{ notes: [note("plans/x/HANDOFF.md", "Retry plan"), plan] }];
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
