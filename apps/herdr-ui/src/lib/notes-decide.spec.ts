import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { canStart, named, startNotes, type NotesInstance } from "../test/notes-instance.ts";
import {
  asked,
  batchesIn,
  decideRows,
  forgetWrites,
  leaveBatches,
  overOf,
  replacing,
  undoDecided,
} from "../mods/notes/lists/ideas.act.js";
import {
  chosenIdeas,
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
    (r: { id: string }) => r.id === `ideas:ideas/${name}#${n}`,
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

test("an empty item, and two items with the same title", async () => {
  const empty = await pick("### 1. Empty\n### 2. Next\n\n- Size: S\n", 1);
  expect(empty.text).toBe(`### 1. Empty\nStatus: picked ${DAY}\n### 2. Next\n\n- Size: S\n`);
  const bare = await pick("### 1. Last", 1);
  expect(bare.text).toBe(`### 1. Last\nStatus: picked ${DAY}`);
  const twins = "### 1. Same\n\n- Size: S\n\n### 2. Same\n\n- Size: L\n";
  const r = await pick(twins, 2, "reject");
  expect(r.text).toBe(`${twins}- Status: rejected ${DAY}\n`.replace("\n\n### 2", "\n\n### 2"));
  expect(r.text.startsWith("### 1. Same\n\n- Size: S\n\n### 2. Same")).toBe(true);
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

test("an item whose status says something is asked about before it is replaced", () => {
  const files = {
    [key("a.md")]: "### 1. T\n\n- Status: built, uncommitted\n\n### 2. U\n\n- Size: S\n",
  };
  const rows = [...rowsOf(files, "decided").rows, ...rowsOf(files).rows];
  expect(rows[0].word).toBe("built, uncommitted");
  expect(replacing([rows[0]], "pick")?.text).toBe("Says: built, uncommitted. Replace it?");
  expect(replacing([rows[1]], "pick")).toBeNull();
  expect(replacing(rows, "pick")?.text).toContain("Says: built");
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
  expect(targetsOfIdeas(rows, {}, "a#1").map((r: { id: string }) => r.id)).toEqual(["a#1"]);
  expect(targetsOfIdeas(rows, {}, "b")).toEqual([]);
  expect(chosenIdeas(rows, { b: true })).toEqual([]);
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
