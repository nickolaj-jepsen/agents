import { clean } from "@agents/notes/clean.ts";
import { expect, test } from "vitest";
import {
  decisionOf,
  ideasOf,
  itemsOf,
  remainderOf,
  keepOf,
  restOf,
  headOf,
  ideaLayout,
  sameItem,
  sizeOf,
  stepIdeas,
} from "../mods/notes/lists/ideas.pure.js";
import { outlineOf } from "../mods/notes/readers/outline.pure.js";
import { TABS } from "../mods/notes/tabs.js";

// The Ideas list and what a reader of an idea or finding file shows, from the file's own text.
// Fixtures are invented.

const FILE = [
  "# Ideas: widgets (a parenthesis)",
  "",
  "Status: built, for the whole file, which no item inherits.",
  "",
  "## Ideas",
  "",
  "### 1. Cache the lookups",
  "",
  "Some words around the fields.",
  "",
  "- Evidence: three runs",
  "- Layer: the runner · Fix: add a map",
  "- Size: S · Next: build",
  "- Status: picked 2026-11-02, with a plan",
  "",
  "### 2. Drop the retry",
  "",
  "- Size: M · Next: build",
  "- Status: Rejected after grilling: it hides faults",
  "",
  "### 3. Rename the flag",
  "",
  "- Size: L",
  "- Status: open, waiting on a reply",
  "",
  "### 4. Add a probe",
  "",
  "- Why: it is cheap",
  "- Size: S · Status: mostly declined after grilling",
  "",
  "## Rejected",
  "",
  "- Not an item.",
  "",
].join("\n");

const item = (text: string, n: number) => {
  const found = itemsOf(text).items.find((i: { number: number }) => i.number === n);
  if (!found) throw new Error(`no item ${n}`);
  return found;
};

test("a file's numbered items carry number, title, size, fields and their own status", () => {
  const { items } = itemsOf(FILE);
  expect(items.map((i: { number: number }) => i.number)).toEqual([1, 2, 3, 4]);
  expect(items.map((i: { title: string }) => i.title)).toEqual([
    "Cache the lookups",
    "Drop the retry",
    "Rename the flag",
    "Add a probe",
  ]);
  expect(items.map((i: { size: string | null }) => i.size)).toEqual(["S", "M", "L", "S"]);
  expect(item(FILE, 1).fields).toEqual([
    { name: "Evidence", value: "three runs" },
    { name: "Layer", value: "the runner" },
    { name: "Fix", value: "add a map" },
    { name: "Next", value: "build" },
  ]);
  // A status in the line with the size is that item's status too.
  expect(item(FILE, 4).status).toBe("mostly declined after grilling");
  // The status line before the first item belongs to the file, not to any item.
  expect(item(FILE, 3).status).toBe("open, waiting on a reply");
  expect(sizeOf("S")).toBe("Small");
  expect(sizeOf("S/M")).toBe("S/M");
});

test("an item ends where the next heading begins, and the last one before a section", () => {
  const first = item(FILE, 1);
  expect(FILE.slice(first.from, first.to).startsWith("### 1. Cache")).toBe(true);
  expect(FILE.slice(first.from, first.to).endsWith("with a plan\n\n")).toBe(true);
  const last = item(FILE, 4);
  expect(FILE.slice(last.to).startsWith("## Rejected")).toBe(true);
});

test("a decision is only what the item records, shown as written", () => {
  const word = (n: number) => decisionOf(item(FILE, n).status);
  expect(word(1)).toEqual({ decided: true, word: "picked 2026-11-02, with a plan" });
  // Neither of these is shown as picked, and both record a decision.
  expect(word(2)).toEqual({ decided: true, word: "Rejected after grilling: it hides faults" });
  expect(word(4)).toEqual({ decided: true, word: "mostly declined after grilling" });
  // "open" is no decision, though it is a status.
  expect(word(3)).toEqual({ decided: false, word: "open, waiting on a reply" });
  // A value that can't be placed is not claimed as a decision; it is kept to show as written.
  expect(decisionOf("investigated, no implementation changes")).toEqual({
    decided: false,
    word: "investigated, no implementation changes",
  });
  expect(decisionOf("not built yet").decided).toBe(false);
  expect(decisionOf(null)).toEqual({ decided: false, word: null });
  expect(decisionOf("").decided).toBe(false);
});

test("a heading in a code fence or a front-matter block is not an item", () => {
  const text = [
    "---",
    "### 9. In front matter",
    "---",
    "### 1. Real",
    "",
    "```md",
    "### 2. Quoted",
    "- Status: picked",
    "```",
    "",
    "- Size: S",
    "",
    "### 3. Also real",
    "",
  ].join("\n");
  const { items } = itemsOf(text);
  expect(items.map((i: { number: number }) => i.number)).toEqual([1, 3]);
  // A status line inside the fence is code, not the item's status.
  expect(items[0]?.status).toBeNull();
  expect(items[0]?.size).toBe("S");
});

test("a file without numbered items has none, and is one plain row", () => {
  const plain = "# Ideas\n\n1. **Do a thing** · M · status: open\n2. **Another** · S\n";
  expect(itemsOf(plain).items).toEqual([]);
  const note = {
    id: "a",
    name: "plain.md",
    path: "ideas/plain.md",
    type: "idea",
    kind: "markdown",
    at: 1,
  };
  const snapshot = { groups: [{ label: "ideas", notes: [note] }] };
  const list = ideasOf(
    snapshot,
    () => plain,
    () => ({ title: "Plain" }),
  );
  expect(list.groups).toHaveLength(1);
  expect(list.groups[0]?.items).toBeNull();
  expect(list.undecided).toBe(1);
});

test("the list groups by file, one row per item, and splits No decision from Decided", () => {
  const a = { id: "a", name: "a.md", path: "ideas/a.md", type: "idea", kind: "markdown", at: 5 };
  const b = {
    id: "b",
    name: "b.md",
    path: "findings/b.md",
    type: "finding",
    kind: "markdown",
    at: 9,
  };
  const unread = {
    id: "c",
    name: "c.md",
    path: "ideas/c.md",
    type: "idea",
    kind: "markdown",
    at: 1,
  };
  const other = {
    id: "d",
    name: "d.md",
    path: "plans/d.md",
    type: "plan",
    kind: "markdown",
    at: 1,
  };
  const snapshot = { groups: [{ label: "x", notes: [a, b, unread, other] }] };
  const texts: Record<string, string> = { a: FILE, b: "### 1. One\n\n- Size: S\n" };
  const title = (n: { name: string }) => ({
    title: n.name === "a.md" ? "Ideas: widgets (a parenthesis)" : "Findings: B",
  });
  const list = ideasOf(snapshot, (n: { id: string }) => texts[n.id], title);
  // Newest file first; the unread file is a plain row until it is read.
  expect(list.groups.map((g: { note: { id: string } }) => g.note.id)).toEqual(["b", "a", "c"]);
  expect(list.groups[1]?.title).toBe("widgets");
  const open = ideasOf(snapshot, (n: { id: string }) => texts[n.id], title, "open");
  expect(open.rows.map((r: { id: string }) => r.id)).toEqual(["b#0", "a#2", "c"]);
  const decided = ideasOf(snapshot, (n: { id: string }) => texts[n.id], title, "decided");
  expect(decided.rows.map((r: { id: string }) => r.id)).toEqual(["a#0", "a#1", "a#3"]);
  expect(list.undecided).toBe(3);
  expect(list.decided).toBe(3);
});

test("keys walk the rows and Enter opens the file of the row", () => {
  const rows = [
    { id: "a#1", note: { id: "a" } },
    { id: "a#2", note: { id: "a" } },
  ];
  expect(stepIdeas(rows, null, "down")).toEqual({ cursor: "a#1" });
  expect(stepIdeas(rows, "a#1", "j")).toEqual({ cursor: "a#2" });
  expect(stepIdeas(rows, "a#2", "enter")).toEqual({ open: { id: "a" } });
  expect(stepIdeas(rows, "a#1", "x")).toBeNull();
});

test("the tab is shown and has no number", () => {
  const tab = TABS.find((t) => t.id === "ideas");
  expect(tab?.shown).toBe(true);
  expect(tab?.badge).toBeUndefined();
});

test("what a decision would edit: the status line, or the place for a new one, in the file's line ends", () => {
  const withStatus = item(FILE, 1);
  const line = FILE.slice(withStatus.edit.status?.from, withStatus.edit.status?.to);
  expect(line).toBe("- Status: picked 2026-11-02, with a plan");
  // An item with no status line: a new line goes after its last line of text, before the blank.
  const bare = "### 1. A\n\n- Size: S\n\n### 2. B\n\nWords.\n";
  const one = item(bare, 1);
  expect(one.edit.status).toBeNull();
  expect(bare.slice(0, one.edit.insertAt)).toBe("### 1. A\n\n- Size: S\n");
  expect(one.edit.bullet).toBe("- ");
  // The last item of a file without a closing newline needs one before the new line.
  const last = item(bare.trimEnd(), 2);
  expect(last.edit.insertAt).toBe(bare.trimEnd().length);
  expect(last.edit.lead).toBe("\n");
  expect(last.edit.bullet).toBe("");
  // CRLF: every line end the edit writes is the file's.
  const crlf = bare.replace(/\n/g, "\r\n");
  const two = item(crlf, 1);
  expect(two.edit.eol).toBe("\r\n");
  expect(crlf.slice(0, two.edit.insertAt)).toBe("### 1. A\r\n\r\n- Size: S\r\n");
  expect(crlf.slice(two.from, two.to)).toBe("### 1. A\r\n\r\n- Size: S\r\n\r\n");
  // A status in the size line is replaced as a piece of that line.
  const inline = item(FILE, 4);
  expect(FILE.slice(inline.edit.status?.from, inline.edit.status?.to)).toBe(
    "Status: mostly declined after grilling",
  );
  expect(inline.edit.status?.own).toBe(false);
});

test("the words around an item's fields stay: its heading and field lines are drawn apart, the rest is kept", () => {
  const one = item(FILE, 1);
  expect(remainderOf(FILE, one.from, one.to, one)).toBe("Some words around the fields.");
  // A heading inside the item ends its section there.
  const text = "### 1. A\n\n- Size: S\nBefore.\n\n#### Inner\n\n- Why: kept here\n";
  const a = item(text, 1);
  const cut = text.indexOf("#### Inner");
  expect(remainderOf(text, a.from, cut, a)).toBe("Before.");
});

test("a field line under a #### heading in an item is drawn once, at the item's head", () => {
  const text =
    "### 1. A\n\n- Size: S\n\n#### Inner\n\n- Why: kept here\nWords after it.\n\n### 2. B\n\n- Size: M\n";
  const { items } = itemsOf(text);
  const { sections } = outlineOf(text);
  expect(items[0]!.fields).toEqual([{ name: "Why", value: "kept here" }]);
  const at = sections.findIndex((section) => section.text.startsWith("#### Inner"));
  const shown = keepOf(text, sections, at, items[0]!);
  expect(shown).not.toContain("kept here");
  expect(shown).toContain("#### Inner");
  expect(shown).toContain("Words after it.");
});

test("an item's words keep their links and stop at the next item, whatever the line ends", () => {
  const raw =
    "# Ideas\r\n\r\n### 1. Map\r\n\r\nSee [the runs][1].\r\n\r\n- Size: S\r\n\r\n### 2. List\r\n\r\nOther words.\r\n\r\n## Links\r\n\r\n[1]: https://example.org\r\n";
  const text = clean(raw);
  const { sections } = outlineOf(text);
  const drawn = itemsOf(text).items.map((item) => {
    const i = sections.findIndex((section) => section.offset === item.from);
    return restOf(text, sections, i, item);
  });
  expect(drawn).toEqual(["See [the runs][1].\n\n[1]: https://example.org", "Other words."]);
});

test("a file's name as its heading drops the label, the parenthesis and nothing else", () => {
  expect(headOf("Findings: harbour sessions (round 2)")).toBe("harbour sessions");
  expect(headOf("Ideas: agent instructions")).toBe("agent instructions");
  expect(headOf("Finding: one")).toBe("one");
  // A word of the label inside the title stays, and a title that is only the label is kept.
  expect(headOf("Ideas for the quay")).toBe("Ideas for the quay");
  expect(headOf("Findings:")).toBe("Findings:");
});

test("a size that records nothing is left blank, and any other is shown as written", () => {
  expect(sizeOf("?")).toBeUndefined();
  expect(sizeOf("-")).toBeUndefined();
  expect(sizeOf("")).toBeUndefined();
  expect(sizeOf("L")).toBe("Large");
  expect(sizeOf("S/M")).toBe("S/M");
  expect(sizeOf("XL")).toBe("XL");
});

test("an item's row takes one line or two for its title, so its size is known before it is drawn", () => {
  const SHORT = "Say why a turn stopped";
  const LONG = "Landing a branch silently removed features, and the lead's own check missed it";
  const row = (title: string, word: string | null = null) => ({ state: "item", title, word });
  const lay = (r: object, width = 368) => ideaLayout(r as never, width);
  expect(lay(row(SHORT)).lines).toBe(1);
  expect(lay(row(LONG)).lines).toBe(2);
  expect(lay(row(LONG.repeat(3))).lines).toBe(2);
  expect(lay(row(LONG.repeat(3))).title.endsWith("…")).toBe(true);
  expect(lay(row(LONG)).size).toBeGreaterThan(lay(row(SHORT)).size);
  // A status word takes a line of its own; a wider panel takes the long title in one line.
  expect(lay(row(SHORT, "picked 2026-12-01")).size).toBeGreaterThan(lay(row(SHORT)).size);
  expect(lay(row(LONG), 900).lines).toBe(1);
  // A file that is one plain row has its own height, with a gap above it.
  expect(lay({ state: "plain", title: SHORT }).size).toBeGreaterThan(lay(row(SHORT)).size - 1);
  expect(Number.isInteger(lay(row(LONG)).size)).toBe(true);
});

test("a bar belongs to the drawn item only when the file's own item has its number and title", () => {
  const raw =
    "# Ideas\n\nA note.\r### 1. Ghost\n\n- Size: L\n\n### 1. Real\n\n- Size: S\n\n### 2. Other\n";
  const drawn = itemsOf(clean(raw)).items;
  const own = itemsOf(raw).items;
  expect(drawn.map((i: { title: string }) => i.title)).toEqual(["Ghost", "Real", "Other"]);
  // By index the second raw item is "Real", which sits under the drawn "Ghost": same number.
  expect(sameItem(own[0], drawn[0])).toBe(false);
  expect(sameItem(own[0], drawn[1])).toBe(true);
  expect(sameItem(own[1], drawn[2])).toBe(true);
  expect(sameItem(undefined, drawn[0])).toBe(false);
});
