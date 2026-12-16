import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { canStart, named, startNotes, type NotesInstance } from "../test/notes-instance.ts";
import {
  asked,
  batchesIn,
  choose,
  confirmAsk,
  decideRows,
  exclusive,
  forgetWrites,
  leaveBatches,
  liveAsk,
  overOf,
  replacing,
  running,
  undoDecided,
} from "../mods/notes/lists/ideas.act.js";
import { undoWords } from "../mods/notes/lists/acts.js";
import { GROUP_HEAD, IDEA_ROW_PLAIN } from "../mods/notes/ui.js";
import {
  chosenIdeas,
  heldMarks,
  isMarked,
  toggledIdea,
  cursorAfter,
  dateOf,
  itemsOf,
  ideasOf,
  stepIdeas,
  targetsOfIdeas,
} from "../mods/notes/lists/ideas.pure.js";

// Pick and Reject: one `Status:` line of an item written through the guarded write, over a fake
// disk. Every other byte of the file must stay. Fixtures are invented.

const SHELF = "/data/agents/store/harbour-1a2b3c4d";
const ROOT = "/repo/.agents/store";
const AT = new Date(2026, 11, 16, 0, 30).getTime(); // 00:30 local: the local date, not UTC's
const DAY = "2026-12-16";

type Files = Record<string, string>;
function disk(files: Files, real: Record<string, string> = {}) {
  return {
    files,
    stat: async (path: string, o?: { version?: boolean }) =>
      path in files
        ? {
            kind: "file" as const,
            size: 1,
            realPath: real[path] ?? path.replace(ROOT, SHELF),
            ...(o?.version ? { version: `t:${files[path]}` } : {}),
          }
        : undefined,
    read: async (path: string, o?: { version?: string }) =>
      o?.version !== undefined && o.version !== `t:${files[path]}` ? undefined : files[path],
    write: async (path: string, text: string, o?: { version?: string }) => {
      if (o?.version !== `t:${files[path]}`) return false;
      files[path] = text;
      return true;
    },
  };
}

const note = (name: string, type = "idea") => ({
  id: `ideas:ideas/${name}`,
  name,
  file: `${ROOT}/ideas/${name}`,
  path: `ideas/${name}`,
  at: 1,
  type,
  kind: "markdown",
});
const snapshot = (...names: string[]) => ({
  shelf: SHELF,
  groups: [{ label: "ideas", notes: names.map((n) => note(n)) }],
});
const where = { shelf: SHELF, memory: null };

/** The Ideas list's rows for `files`, as the tab builds them from its cached texts. */
function rowsOf(files: Files, view: "open" | "decided" = "open", cached = files): any {
  const names = Object.keys(files).map((f) => f.split("/").pop() as string);
  return ideasOf(
    snapshot(...names),
    (n: { name: string }) => cached[`${ROOT}/ideas/${n.name}`],
    () => ({ title: "File" }),
    view,
    undefined,
    (n: { path: string }, c: string | undefined) => overOf(SHELF, n, c),
  );
}
const key = (name: string) => `${ROOT}/ideas/${name}`;
const rowOf = (files: Files, n: number, name = "a.md"): any =>
  [...rowsOf(files).rows, ...rowsOf(files, "decided").rows].find(
    (r: { number: number; note: { name: string } }) => r.number === n && r.note.name === name,
  );
beforeEach(() => {
  leaveBatches();
  forgetWrites();
  asked.now = null;
});

async function pick(text: string, n: number, verb: "pick" | "reject" = "pick") {
  const files = { [key("a.md")]: text };
  const d = disk(files);
  const row = rowOf(files, n);
  const said = await decideRows(d, where, [row], verb, () => AT);
  return { said, text: files[key("a.md")] as string, d, files };
}

const BASIC = "# Ideas (x)\n\n### 1. First\n\n- Size: S\n- Why: a\n\n### 2. Second\n\n- Size: M\n";

test("an item without a status gets one line, in the form its fields use", async () => {
  const r = await pick(BASIC, 1);
  expect(r.text).toBe(
    `# Ideas (x)\n\n### 1. First\n\n- Size: S\n- Why: a\n- Status: picked ${DAY}\n\n### 2. Second\n\n- Size: M\n`,
  );
  expect(r.said).toMatchObject({ text: "Picked 1 item.", warn: false });
});

test("the last item in a file, with and without a last line end", async () => {
  const withEnd = await pick(BASIC, 2, "reject");
  expect(withEnd.text).toBe(`${BASIC}- Status: rejected ${DAY}\n`);
  const noEnd = await pick(BASIC.slice(0, -1), 2, "reject");
  expect(noEnd.text).toBe(`${BASIC}- Status: rejected ${DAY}`);
});

test("CRLF files get CRLF, tabs and plain fields keep their indent", async () => {
  const crlf = await pick(BASIC.replace(/\n/g, "\r\n"), 1);
  expect(crlf.text).toBe(
    BASIC.replace(/\n/g, "\r\n").replace("- Why: a\r\n", `- Why: a\r\n- Status: picked ${DAY}\r\n`),
  );
  const tabs = await pick("### 1. T\n\n\tEvidence: x\n\tSize: S\n", 1);
  expect(tabs.text).toBe(`### 1. T\n\n\tEvidence: x\n\tSize: S\n\tStatus: picked ${DAY}\n`);
});

test("an existing status line is replaced where it is, bullet and line end kept", async () => {
  const text = "### 1. T\r\n\r\n- Size: S\r\n- Status: open\r\n- Why: w\r\n";
  const r = await pick(text, 1, "reject");
  expect(r.text).toBe(`### 1. T\r\n\r\n- Size: S\r\n- Status: rejected ${DAY}\r\n- Why: w\r\n`);
  const bold = await pick("### 1. T\n\n**Status:** built\n", 1);
  expect(bold.text).toBe(`### 1. T\n\n**Status:** picked ${DAY}\n`);
});

test("fields on one line: only the status piece changes", async () => {
  const r = await pick("### 1. T\n\n- Size: S · Status: open · Why: w\n", 1);
  expect(r.text).toBe(`### 1. T\n\n- Size: S · Status: picked ${DAY} · Why: w\n`);
});

test("a status in a code fence or a quote is not one; the line is added", async () => {
  const text = "### 1. T\n\n- Size: S\n\n```\nStatus: built\n```\n\n> Status: built\n";
  const r = await pick(text, 1);
  expect(r.text).toBe(`${text}- Status: picked ${DAY}\n`);
  // A numbered heading inside a fence is not an item.
  expect(rowsOf({ [key("a.md")]: "```\n### 1. Not\n```\n" }).rows).toHaveLength(1);
  expect(rowsOf({ [key("a.md")]: "```\n### 1. Not\n```\n" }).rows[0].state).toBe("plain");
});

test("an empty item", async () => {
  const empty = await pick("### 1. Empty\n### 2. Next\n\n- Size: S\n", 1);
  expect(empty.text).toBe(`### 1. Empty\nStatus: picked ${DAY}\n### 2. Next\n\n- Size: S\n`);
  const bare = await pick("### 1. Last", 1);
  expect(bare.text).toBe(`### 1. Last\nStatus: picked ${DAY}`);
});

test("text beyond ASCII before the item: offsets are string offsets and the bytes stay", async () => {
  const text = "# Ideér 🚢 æøå\n\n### 1. Ünï — tést 😀\n\n- Size: S\n\n### 2. Næste\n\n- Size: M\n";
  const r = await pick(text, 2);
  expect(r.text).toBe(`${text}- Status: picked ${DAY}\n`);
  forgetWrites();
  const first = await pick(text, 1);
  expect(first.text).toBe(text.replace("- Size: S\n", `- Size: S\n- Status: picked ${DAY}\n`));
});

test("the date is the clock's local date", () => {
  expect(dateOf(AT)).toBe(DAY);
});

test("a file changed since the list was drawn is refused, and the item is not looked for again", async () => {
  const files = { [key("a.md")]: BASIC };
  const row = rowOf(files, 2);
  const d = disk(files);
  // An agent inserts a line above, so the shown offsets point elsewhere now.
  files[key("a.md")] = `Intro line\n${BASIC}`;
  const said = await decideRows(d, where, [row], "pick", () => AT);
  expect(said.warn).toBe(true);
  expect(said.text).toContain("changed since it was read");
  expect(files[key("a.md")]).toBe(`Intro line\n${BASIC}`);
  expect(batchesIn(SHELF)).toEqual([]);
});

test("a file whose link leaves the store, and memory, are not written", async () => {
  const files = { [key("a.md")]: BASIC };
  const row = rowOf(files, 1);
  const out = disk(files, { [key("a.md")]: "/elsewhere/a.md" });
  const said = await decideRows(out, where, [row], "pick", () => AT);
  expect(said.warn).toBe(true);
  expect(said.text).toContain("leads outside the store");
  expect(files[key("a.md")]).toBe(BASIC);
  const mem = await decideRows(
    disk(files),
    { shelf: SHELF, memory: `${SHELF}/ideas` },
    [row],
    "pick",
    () => AT,
  );
  expect(mem.text).toContain("memory");
  expect(files[key("a.md")]).toBe(BASIC);
});

test("Undo gives back the original bytes, the latest batch first", async () => {
  const files = { [key("a.md")]: BASIC };
  const d = disk(files);
  await decideRows(d, where, [rowOf(files, 1)], "pick", () => AT);
  const after1 = files[key("a.md")] as string;
  // The second press starts from what was written, without the catalogue having read it.
  const second = rowOf({ [key("a.md")]: BASIC }, 2);
  await decideRows(d, where, [second], "reject", () => AT);
  expect(files[key("a.md")]).toBe(
    `# Ideas (x)\n\n### 1. First\n\n- Size: S\n- Why: a\n- Status: picked ${DAY}\n\n### 2. Second\n\n- Size: M\n- Status: rejected ${DAY}\n`,
  );
  expect(batchesIn(SHELF)).toHaveLength(2);
  expect((await undoDecided(d, where)).text).toBe("Restored 1 item.");
  expect(files[key("a.md")]).toBe(after1);
  expect((await undoDecided(d, where)).text).toBe("Restored 1 item.");
  expect(files[key("a.md")]).toBe(BASIC);
  expect((await undoDecided(d, where)).text).toBe("Nothing to undo.");
});

test("several items across files are one batch, and one Undo takes all back", async () => {
  const other = "### 1. Other\n\n- Size: L\n";
  const files = { [key("a.md")]: BASIC, [key("b.md")]: other };
  const d = disk(files);
  const list = rowsOf(files).rows;
  const said = await decideRows(d, where, [list[0], list[1], list[2]], "pick", () => AT);
  expect(said.text).toBe("Picked 3 items.");
  expect(files[key("a.md")]?.match(/Status: picked/g)).toHaveLength(2);
  expect(files[key("b.md")]).toBe(`${other}- Status: picked ${DAY}\n`);
  expect(batchesIn(SHELF)).toHaveLength(1);
  await undoDecided(d, where);
  expect(files).toEqual({ [key("a.md")]: BASIC, [key("b.md")]: other });
});

test("a decided item moves to Decided at once, and the counts follow", async () => {
  const files = { [key("a.md")]: BASIC };
  const d = disk(files);
  const before = rowsOf(files);
  expect([before.undecided, before.decided]).toEqual([2, 0]);
  await decideRows(d, where, [before.rows[0]], "pick", () => AT);
  // The catalogue still holds the old text.
  const now = rowsOf(files, "open", { [key("a.md")]: BASIC });
  expect([now.undecided, now.decided]).toEqual([1, 1]);
  const decided = rowsOf(files, "decided", { [key("a.md")]: BASIC });
  expect(decided.rows[0].word).toBe(`picked ${DAY}`);
  await undoDecided(d, where);
  const back = rowsOf(files, "open", { [key("a.md")]: files[key("a.md")] as string });
  expect([back.undecided, back.decided]).toEqual([2, 0]);
});

test("a second pick stands while the catalogue has only read the first, and a third goes on from it", async () => {
  const files = { [key("a.md")]: BASIC };
  const d = disk(files);
  await decideRows(d, where, [rowOf(files, 1)], "pick", () => AT);
  const first = files[key("a.md")] as string;
  await decideRows(d, where, [rowOf({ [key("a.md")]: BASIC }, 2)], "pick", () => AT);
  const second = files[key("a.md")] as string;
  // The catalogue read the file between the two: the first pick's text, at the first pick's time.
  const between = { ...note("a.md"), at: 2 };
  expect(overOf(SHELF, between, first)?.text).toBe(second);
  const { rows } = ideasOf(
    { shelf: SHELF, groups: [{ notes: [between] }] } as never,
    () => first,
    () => ({ title: "File" }),
    "decided",
    undefined,
    (n: { path: string }, c: string | undefined) => overOf(SHELF, n, c),
  );
  expect(rows).toHaveLength(2);
  const said = await decideRows(d, where, [rows[0] as never], "reject", () => AT);
  expect(said.warn).toBeFalsy();
  expect(said.text).toBe("Rejected 1 item.");
});

test("a file that returns to its old bytes at a new time is what it says, not what was written", async () => {
  const files = { [key("a.md")]: BASIC };
  const d = disk(files);
  await decideRows(d, where, [rowOf(files, 1)], "pick", () => AT);
  // Another hand puts the old bytes back; the catalogue reads them at a new time.
  files[key("a.md")] = BASIC;
  const later = { ...note("a.md"), at: 2 };
  expect(overOf(SHELF, later, BASIC)).toBeUndefined();
  const rows = ideasOf(
    { shelf: SHELF, groups: [{ notes: [later] }] } as never,
    () => BASIC,
    () => ({ title: "File" }),
    "open",
    undefined,
    (n: { path: string }, c: string | undefined) => overOf(SHELF, n, c),
  );
  expect([rows.undecided, rows.decided]).toEqual([2, 0]);
  const said = await decideRows(d, where, [rows.rows[1] as never], "pick", () => AT);
  expect(said.text).toBe("Picked 1 item.");
});

test("an item whose status says something is asked about, by name and with the status shortened", () => {
  const files = {
    [key("a.md")]: "### 1. T\n\n- Status: built, uncommitted\n\n### 2. U\n\n- Size: S\n",
  };
  const rows = [...rowsOf(files, "decided").rows, ...rowsOf(files).rows];
  expect(rows[0].word).toBe("built, uncommitted");
  expect(replacing([rows[0]], "pick")?.text).toBe(
    'Item 1, "T", already says "built, uncommitted". Replace it?',
  );
  expect(replacing([rows[1]], "pick")).toBeNull();
  expect(replacing(rows, "pick")?.text).toBe(
    '1 of these 2 ideas already has a status: item 1, "T" says "built, uncommitted". Replace it?',
  );
  const three = [rows[0], { ...rows[1], word: "rejected" }, { ...rows[1], number: 3, word: null }];
  expect(replacing(three, "pick")?.text).toBe(
    '2 of these 3 ideas already have a status, among them item 1, "T", which says "built, uncommitted". Replace them?',
  );
  const long = { ...rows[0], word: `built ${"x".repeat(200)}` };
  expect(replacing([long], "pick")?.text.length).toBeLessThan(110);
});

test("two items with the same number and title are two rows, and each press writes its own", async () => {
  const twins = "### 1. Same\n\n- Size: S\n\n## S2\n\n### 1. Same\n\n- Size: L\n";
  const files = { [key("a.md")]: twins };
  const d = disk(files);
  const rows = rowsOf(files).rows;
  expect(new Set(rows.map((r: { id: string }) => r.id)).size).toBe(2);
  await decideRows(d, where, [rows[1]], "pick", () => AT);
  await decideRows(d, where, [rows[0]], "reject", () => AT);
  await decideRows(d, where, [rows[1]], "reject", () => AT);
  expect(files[key("a.md")]).toBe(
    `### 1. Same\n\n- Size: S\n- Status: rejected ${DAY}\n\n## S2\n\n### 1. Same\n\n- Size: L\n- Status: rejected ${DAY}\n`,
  );
});

test("an item that ends in a code block never closed is refused, and the file stays", async () => {
  const text = "### 1. T\n\n- Size: S\n\n```\ncode\n";
  const r = await pick(text, 1);
  expect(r.text).toBe(text);
  expect(r.said.warn).toBe(true);
  expect(r.said.text).toContain("never closed");
  expect(r.said.text).not.toContain("Picked");
  expect(batchesIn(SHELF)).toEqual([]);
});

test("a new line after a quote or prose gets a blank line before it; after a bullet it does not", async () => {
  expect((await pick("### 1. T\n\nSome prose.\n", 1)).text).toBe(
    `### 1. T\n\nSome prose.\n\nStatus: picked ${DAY}\n`,
  );
  expect((await pick("### 1. T\n\n> a quote\n", 1)).text).toBe(
    `### 1. T\n\n> a quote\n\nStatus: picked ${DAY}\n`,
  );
  expect((await pick("### 1. T\r\n\r\nprose", 1)).text).toBe(
    `### 1. T\r\n\r\nprose\r\n\r\nStatus: picked ${DAY}`,
  );
  expect((await pick("### 1. T\n\n- Why: a\n> a quote\n", 1)).text).toBe(
    `### 1. T\n\n- Why: a\n> a quote\n- Status: picked ${DAY}\n`,
  );
});

test("done holds only the rows that were written", async () => {
  const files = { [key("a.md")]: BASIC };
  const rows = rowsOf(files).rows;
  const gone = { ...rows[1], title: "Not in the file" };
  const said = await decideRows(disk(files), where, [rows[0], gone], "pick", () => AT);
  expect(said.done).toEqual([rows[0].id]);
  expect(said.text).toContain("not in the file as it was shown");
});

test("itemsOf stays fast on a planted text of the largest size", () => {
  const time = (text: string) => {
    const t0 = performance.now();
    itemsOf(text);
    return performance.now() - t0;
  };
  expect(time("### 1. a\n".repeat(25000))).toBeLessThan(300);
  expect(time(`### 1. T\n\n- Size: S${" ".repeat(60000)}x\n`)).toBeLessThan(300);
  expect(time(`### 1. T\n\n- Size: S${"\t".repeat(60000)}·x\n`)).toBeLessThan(300);
  // The pieces of a line of fields are still set apart by the dot before a name.
  const item = itemsOf("### 1. T\n\n- Size:  S  ·  Why: w · not a name\n").items[0]!;
  expect(item.fields).toEqual([{ name: "Why", value: "w · not a name" }]);
  expect(item.size).toBe("S");
});

test("Undo counts items, not files, and the nouns agree", async () => {
  const files = { [key("a.md")]: BASIC };
  const d = disk(files);
  const rows = rowsOf(files).rows;
  expect((await decideRows(d, where, rows, "pick", () => AT)).text).toBe("Picked 2 items.");
  const latest = batchesIn(SHELF).at(-1)!;
  expect(undoWords(latest, "item")).toEqual({
    label: "Undo (2)",
    tooltip: "Puts all 2 items of the latest batch back as they were: a.md",
  });
  expect(undoWords([{ ...latest[0]!, count: 1 }], "item").label).toBe("Undo");
  expect((await undoDecided(d, where)).text).toBe("Restored 2 items.");
  expect(files[key("a.md")]).toBe(BASIC);
});

describe("the question before a status is replaced", () => {
  const files = { [key("a.md")]: "### 1. T\n\n- Status: built\n\n### 2. U\n\n- Status: open\n" };
  const rows = () => rowsOf(files, "decided").rows.concat(rowsOf(files).rows);

  test("p or r again does not confirm; only a confirm does, on rows that are as they were", () => {
    const [one] = rows();
    expect(choose("list", SHELF, [one], "pick")).toBe("ask");
    expect(choose("list", SHELF, [one], "pick")).toBe("ask");
    expect(choose("list", SHELF, [one], "reject")).toBe("ask");
    expect(confirmAsk("list", SHELF, [one])).toMatchObject({ verb: "reject", rows: [one] });
    expect(choose("list", SHELF, [rowsOf(files).rows[0]], "pick")).toBe("ask");
    expect(choose("list", SHELF, [{ ...one, word: null }], "pick")).toBe("write");
  });

  test("it is gone when the store changes, and belongs to the list or the reader that raised it", () => {
    const [one] = rows();
    choose("list", SHELF, [one], "pick");
    expect(liveAsk("reader", SHELF, [one])).toBeNull();
    expect(liveAsk("list", SHELF, [one])?.text).toContain("Replace it?");
    expect(liveAsk("list", `${SHELF}-other`, [one])).toBeNull();
    expect(confirmAsk("list", `${SHELF}-other`, [one])).toBeNull();
    expect(asked.now).toBeNull();
  });

  test("a row whose text changed is asked again with what is there now; none left drops it", () => {
    const [one, two] = rows();
    choose("list", SHELF, [one], "pick");
    const changed = { ...one, word: "picked 2026-12-01", text: `${one.text}\n` };
    expect(liveAsk("list", SHELF, [changed])?.stale).toBe(true);
    expect(confirmAsk("list", SHELF, [changed])).toEqual({ again: true });
    expect(liveAsk("list", SHELF, [changed])?.stale).toBe(false);
    expect(liveAsk("list", SHELF, [changed])?.text).toContain("picked 2026-12-01");
    expect(confirmAsk("list", SHELF, [changed])).toMatchObject({ verb: "pick" });
    choose("list", SHELF, [one, two], "pick");
    expect(liveAsk("list", SHELF, [two])).toMatchObject({ stale: true, rows: [two] });
    expect(liveAsk("list", SHELF, [{ ...two, id: "other" }])).toBeNull();
    choose("list", SHELF, [one], "pick");
    expect(confirmAsk("list", SHELF, [{ ...one, word: null, text: "new" }])).toBeNull();
    expect(asked.now).toBeNull();
  });
});

test("one write at a time: a second press while one runs does nothing, and a throw frees it", async () => {
  let release = () => {};
  const first = exclusive(() => new Promise<string>((done) => (release = () => done("one"))));
  expect(running.now).toBe(true);
  expect(await exclusive(async () => "two")).toBeUndefined();
  release();
  expect(await first).toBe("one");
  await expect(exclusive(async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
  expect(running.now).toBe(false);
});

test("the cursor goes to the row that takes the place of one that left, or the last", () => {
  const ids = (...n: string[]) => n.map((id) => ({ id }));
  const before = ids("a", "b", "c");
  expect(cursorAfter(before, ids("a", "c"), "b")).toBe("c");
  expect(cursorAfter(before, ids("a", "b"), "c")).toBe("b");
  expect(cursorAfter(before, ids("a", "b", "c"), "b")).toBe("b");
  expect(cursorAfter(before, [], "b")).toBeNull();
  expect(cursorAfter(before, ids("a"), null)).toBeNull();
  // Several rows leave at once: the next one still there, not the one that is far on.
  const five = ids("a", "b", "c", "d", "e");
  expect(cursorAfter(five, ids("d", "e"), "c")).toBe("d");
  expect(cursorAfter(five, ids("a", "b"), "c")).toBe("b");
});

test("a mark holds only while its row has the title it was made on, and is dropped when it doesn't", () => {
  const row = (id: string, title: string) => ({ id, title, state: "item" });
  const rows = [row("n#0", "Lamps"), row("n#1", "Boats")];
  const list = {
    rows,
    groups: [
      { note: { id: "n" }, items: [] },
      { note: { id: "m" }, items: null },
    ],
  };
  let chosen = toggledIdea({}, rows[0]!);
  chosen = toggledIdea(chosen, rows[1]!);
  expect(chosenIdeas(rows, chosen).map((r: { id: string }) => r.id)).toEqual(["n#0", "n#1"]);
  expect(heldMarks(list, chosen)).toBe(chosen);
  // Another program added an item above: the place now holds another title.
  const moved = [row("n#0", "Piers"), row("n#1", "Lamps")];
  expect(isMarked(chosen, moved[1]!)).toBe(false);
  expect(chosenIdeas(moved, chosen)).toEqual([]);
  expect(Object.keys(heldMarks({ ...list, rows: moved }, chosen))).toEqual([]);
  // A row gone from a file that was read loses its mark; a file not read says nothing.
  expect(Object.keys(heldMarks({ ...list, rows: [rows[0]!] }, chosen))).toEqual(["n#0"]);
  const kept = { "m#0": { title: "x" } };
  expect(heldMarks({ rows: [], groups: list.groups }, kept)).toBe(kept);
  // Pressing a marked row lets it go.
  expect(toggledIdea(chosen, rows[0]!)).toEqual({ "n#1": { title: "Boats" } });
});

test("keys: space chooses, p picks, r rejects, u undoes; a plain file has no mark", () => {
  const rows = [
    { id: "a#1", state: "item", note: {} },
    { id: "b", state: "plain", note: {} },
  ];
  expect(stepIdeas(rows, "a#1", "space")).toEqual({ toggle: "a#1" });
  expect(stepIdeas(rows, "b", "space")).toBeNull();
  expect(stepIdeas(rows, "a#1", "p")).toEqual({ act: "pick" });
  expect(stepIdeas(rows, "a#1", "r")).toEqual({ act: "reject" });
  expect(stepIdeas(rows, "a#1", "u")).toEqual({ act: "undo" });
  expect(stepIdeas(rows, "a#1", "y")).toEqual({ act: "yes" });
  expect(targetsOfIdeas(rows, {}, "a#1").map((r: { id: string }) => r.id)).toEqual(["a#1"]);
  expect(targetsOfIdeas(rows, {}, "b")).toEqual([]);
  expect(chosenIdeas(rows, { b: { title: "x" } })).toEqual([]);
});

describe.skipIf(!canStart)(named("Pick, Reject and Undo in a real Herdr"), () => {
  let h: NotesInstance;
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const A =
    "# Ideas: lamps (x)\n\n### 1. Brighter lamps\n\n- Size: M\n- Why: dark pier\n\n### 2. Dimmer lamps\n\n- Size: S\n- Status: built, uncommitted\n";
  const B = "# Ideas: boats (y)\r\n\r\n### 1. Faster boats\r\n\r\n- Size: L\r\n";
  const keep = (png: string, name: string) => {
    if (process.env.NOTES_SHOTS) copyFileSync(png, join(process.env.NOTES_SHOTS, `${name}.png`));
  };
  const read = (name: string) => readFileSync(join(h.store, "ideas", name), "utf8");
  const picked = () =>
    (read("a.md") + read("b.md")).match(/Status: (picked|rejected) \d{4}-\d\d-\d\d/g) ?? [];

  beforeAll(async () => {
    h = await startNotes({ notes: { "ideas/a.md": A, "ideas/b.md": B } });
    if (!(await h.showTab("ideas"))) throw new Error("the Ideas tab never drew");
  }, 900_000);
  afterAll(() => h?.stop(), 60_000);

  test("Pick on the row under the cursor writes one line, and Undo gives the bytes back", async () => {
    h.key("j");
    await pause(300);
    h.key("p");
    expect(await h.until(() => picked().length === 1, 8000), "one item was picked").toBe(true);
    await pause(500);
    h.key("u");
    expect(await h.until(() => read("a.md") === A && read("b.md") === B, 8000), "undone").toBe(
      true,
    );
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("two rows chosen, Reject writes both, and Undo takes both back", async () => {
    h.click(h.tab("ideas"));
    await pause(500);
    // The first test's pick moved the cursor to the row that took its place: back to the top.
    h.key("k");
    await pause(200);
    h.key("-k", "space");
    await pause(200);
    h.key("j");
    await pause(200);
    h.key("-k", "space");
    await pause(400);
    keep(h.shot("ideas-chosen"), "ideas-chosen");
    h.key("r");
    expect(await h.until(() => picked().length === 2, 8000), "two were rejected").toBe(true);
    await pause(500);
    h.key("u");
    expect(await h.until(() => read("a.md") === A && read("b.md") === B, 8000), "undone").toBe(
      true,
    );
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("a press on a row's mark chooses it and opens nothing", async () => {
    h.click(h.tab("ideas"));
    await pause(500);
    // The marks of the two rows, each row under its file's heading, below the tabs and the switch.
    const { x } = h.search(18);
    const first = h.tab("ideas").y + 100;
    for (const y of [first, first + IDEA_ROW_PLAIN + GROUP_HEAD]) h.click({ x, y });
    await h.still(h.list);
    keep(h.shot("ideas-marks"), "ideas-marks");
    h.key("p");
    expect(await h.until(() => picked().length === 2, 8000), "both chosen were picked").toBe(true);
    await pause(500);
    h.key("u");
    expect(await h.until(() => read("a.md") === A && read("b.md") === B, 8000), "undone").toBe(
      true,
    );
  }, 60_000);

  test("the reader has Pick and Reject at each item", async () => {
    h.click(h.tab("ideas"));
    await pause(500);
    h.key("j");
    await pause(200);
    h.key("-k", "Return");
    await pause(1500);
    keep(h.shot("ideas-reader"), "ideas-reader");
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("a status that says something is asked about whole at the panel's width, and y replaces it", async () => {
    const C =
      "# Ideas: nets (z)\n\n### 1. Wider nets\n\n- Size: S\n- Status: investigated, not built yet, waiting for the spring\n";
    h.writeNote("ideas/c.md", C);
    await pause(1500);
    h.click(h.tab("ideas"));
    await pause(1500);
    for (let n = 0; n < 4; n++) h.key("k"); // the first row, the newest file
    await pause(300);
    h.key("p");
    await pause(600);
    h.key("p"); // a second p asks again; it does not confirm
    await pause(600);
    expect(read("c.md")).toBe(C);
    const png = h.shot("ideas-question");
    keep(png, "ideas-question");
    h.key("y");
    expect(
      await h.until(() => /Status: picked \d{4}-\d\d-\d\d/.test(read("c.md")), 8000),
      "y replaced it",
    ).toBe(true);
    expect(h.status().errors).toEqual([]);
  }, 60_000);
});
