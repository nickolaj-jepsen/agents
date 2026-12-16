import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { canStart, named, startNotes, type NotesInstance } from "../test/notes-instance.ts";
import { dismiss, parse, serialize, type Suggestion } from "@agents/docfix/docfix.ts";
import { createController, store } from "../mods/notes/controller.js";
import { createNotes } from "../mods/notes/work.js";
import { TABS, badgeOf, firstTab } from "../mods/notes/tabs.js";
import {
  applyOf,
  applyTextOf,
  chosenOf,
  dismissedText,
  fixView,
  fixesKept,
  fixesOf,
  openBadge,
  stepFixes,
  toggled,
  visibleRows,
} from "../mods/notes/lists/fixes.pure.js";
import {
  applyPaste,
  batchesIn,
  dismissFixes,
  dismissOnce,
  dismissRows,
  hiddenIn,
  leave as leaveFixes,
  targetsOfFixes,
  undoDismiss,
  undoOnce,
  undoWordsIn,
} from "../mods/notes/lists/fixes.act.js";
import { undoWords } from "../mods/notes/lists/acts.js";
import { guardedWrite } from "../mods/notes/write.js";
import { readBody } from "@agents/notes/gather.ts";

// What a mark draws is read off a recording stand-in for the kit's elements.
const drawn = vi.hoisted(() => ({ calls: [] as [string, unknown[]][] }));
vi.mock("gpui-kit", () => {
  const el: object = new Proxy(() => el, {
    get:
      (_t, name) =>
      (...args: unknown[]) => {
        drawn.calls.push([String(name), args]);
        return el;
      },
  });
  return { div: () => el };
});
vi.mock("herdr", () => ({ settings: () => ({ zoom: 1 }) }));
vi.mock("gpui-base", () => ({
  h_flex: () => ({}),
  v_flex: () => ({}),
  v_virtual_list: () => ({}),
  Scrollbar: {},
}));

// The Fixes list over the catalogue as the Notes tab runs it: docfix's own parse and queue decide
// what is open, a fix not read yet has a row under its file name and is not counted, and what is
// drawn is cleaned. The steps are the real ones (`work.js`, `controller.js`) over a fake host;
// fixtures are invented.

type Entry = { name: string; kind: "file" | "dir" | "other"; mtimeMs: number };
type Tree = Record<string, Entry[]>;
type Note = { id: string; file: string; at: number; type: string; path: string };
type Snapshot = { groups: { label: string; notes: Note[] }[]; badge: number };

const HOME = "/home/n";
const STORE = "/data/agents/store/harbour-1a2b3c4d";
const REPO = "/repo";
const ROOT = `${REPO}/.agents/store`;
const link = [
  `root\t${REPO}`,
  `main\t${REPO}`,
  "id\tharbour-1a2b3c4d",
  `store\t${STORE}`,
  "state\tok",
].join("\n");

const file = (name: string, mtimeMs: number): Entry => ({ name, kind: "file", mtimeMs });
const dir = (name: string): Entry => ({ name, kind: "dir", mtimeMs: 0 });

/** A host over `tree` and `texts`; `read` counts, holds `hang` forever, and records how many run at once. */
function fake(tree: Tree, texts: Record<string, string>, { hang = "" } = {}) {
  const seen = { reads: [] as string[], running: 0, most: 0 };
  return {
    seen,
    run: async (argv: string[]) =>
      argv[0] === "sh" && argv[1] === "-c"
        ? { exitCode: 0, stdout: `${link}\n` }
        : { exitCode: 0, stdout: "" },
    list: async (folder: string) => tree[folder] ?? [],
    stat: async (path: string) =>
      path in texts
        ? { kind: "file" as const, size: (texts[path] as string).length, realPath: path }
        : path in tree || path.endsWith("/.agents/store")
          ? { kind: "dir" as const, size: 0, realPath: path }
          : undefined,
    read: async (path: string) => {
      if (path.startsWith(ROOT)) seen.reads.push(path);
      if (hang && path.endsWith(hang)) return new Promise<string>(() => {}) as Promise<string>;
      seen.running += 1;
      seen.most = Math.max(seen.most, seen.running);
      await Promise.resolve();
      seen.running -= 1;
      if (!(path in texts)) throw new Error("no such file");
      return texts[path] as string;
    },
    env: async (name: string) => (name === "HOME" ? HOME : undefined),
    platform: async () => "linux" as const,
  };
}

let now = Date.UTC(2026, 11, 15, 12);
const clock = () => now;
const pending: Promise<void>[] = [];
const spawn = (work: (cx?: unknown) => Promise<void>) => {
  pending.push(work());
};
const settle = async () => {
  for (let pass = 0; pass < 20; pass++) {
    const running = pending.splice(0, pending.length);
    if (!running.length) return;
    await Promise.all(running);
  }
};
const flush = async () => {
  for (let turn = 0; turn < 2000; turn++) await Promise.resolve();
};

function tab(host: ReturnType<typeof fake>, { open = false } = {}) {
  const view = { open, shared: [] as { badge: number }[] };
  const notes = createNotes({
    host,
    home: HOME,
    env: async () => ({ HOME, XDG_DATA_HOME: "/data" }),
    clock,
  });
  const controller = createController({
    notes: () => notes,
    followed: () => ({ cwd: REPO, machine: null }),
    openTab: () => view.open,
    share: (_key: string, value: { badge: number }) => view.shared.push(value),
    clock,
  });
  return { view, notes, controller, snapshot: () => notes.snapshot() as unknown as Snapshot };
}

beforeEach(() => {
  Object.assign(store, {
    key: null,
    at: 0,
    loading: null,
    feeding: false,
    watched: null,
    refused: null,
    shelf: null,
    open: false,
    error: null,
    rev: null,
    list: firstTab(),
  });
  now = Date.UTC(2026, 11, 15, 12);
});
afterEach(settle);

const NOW = "2026-12-14T10:00:00.000Z";
const fix = (over: Partial<Suggestion>): Suggestion => ({
  id: "a-gap",
  target: "docs/a.md",
  kind: "missing",
  claim: "A gap",
  status: "open",
  created: NOW,
  updated: NOW,
  dismissed: "",
  sessions: ["claude:1"],
  evidence: [{ at: NOW, session: "claude:1", text: "It says nothing about the gap." }],
  ...over,
});

function world(texts: Record<string, string>, hang = "") {
  const names = Object.keys(texts);
  const tree: Tree = {
    [ROOT]: [dir("docfix")],
    [`${ROOT}/docfix`]: names.map((name, i) => file(name, now - i * 1000)),
  };
  const host = fake(
    tree,
    Object.fromEntries(names.map((name) => [`${ROOT}/docfix/${name}`, texts[name] as string])),
    { hang },
  );
  const t = tab(host);
  const rows = async () => {
    t.controller.tick(spawn);
    await settle();
    // A read that never answers is not waited for; the others do.
    void t.notes.catalog.fill(t.snapshot().groups.flatMap((g) => g.notes));
    await flush();
    return fixesOf(t.snapshot(), t.controller.textOf);
  };
  return { t, rows };
}

test("Fixes is a drawn tab with a number and nothing at zero", async () => {
  const tabs = TABS.find((x) => x.id === "fixes");
  expect(tabs?.shown).toBe(true);
  expect(badgeOf(tabs as (typeof TABS)[number], { shown: null, notes: null })).toBeNull();
  const { t, rows } = world({ "a.md": serialize(fix({ status: "dismissed", dismissed: NOW })) });
  const got = await rows();
  expect(got.rows).toEqual([]);
  expect(openBadge(t.snapshot(), t.controller.textOf)).toBeNull();
  expect(
    badgeOf(tabs as (typeof TABS)[number], {
      shown: t.snapshot(),
      notes: null,
      textOf: t.controller.textOf,
    }),
  ).toBeNull();
});

test("only open fixes are listed; wrong, missing and stale each read as themselves", async () => {
  const { t, rows } = world({
    "gone.md": serialize(
      fix({ id: "gone", target: "docs/gone.md", status: "dismissed", dismissed: NOW }),
    ),
    "w.md": serialize(fix({ id: "w", target: "docs/b.md", kind: "wrong", claim: "It is wrong" })),
    "m.md": serialize(fix({ id: "m", target: "docs/c.md", kind: "missing" })),
    "s.md": serialize(
      fix({ id: "s", target: "docs/d.md", kind: "stale", sessions: ["pi:1", "pi:2"] }),
    ),
  });
  const got = await rows();
  expect(got.rows.map((r) => [r.title, r.kind])).toEqual([
    ["docs/b.md", "wrong"],
    ["docs/c.md", "missing"],
    ["docs/d.md", "stale"],
  ]);
  expect(got.rows[2]).toMatchObject({ by: "claude", repeats: "2×" });
  expect(got.open).toBe(3);
  expect(
    badgeOf(TABS.find((x) => x.id === "fixes") as (typeof TABS)[number], {
      shown: t.snapshot(),
      notes: null,
      textOf: t.controller.textOf,
    }),
  ).toBe(3);
});

test("a fix not read yet, or that does not parse, has a row by its file name and is not counted", async () => {
  const { rows } = world(
    {
      "stuck-fix.md": serialize(fix({ id: "stuck" })),
      "ok.md": serialize(fix({ id: "ok", target: "docs/ok.md" })),
      "odd.md": "---\nid: odd\ntarget: docs/x.md\nkind: unclear\nstatus: applied\n---\nWords\n",
      "plain.md": "no front matter\n",
    },
    "stuck-fix.md",
  );
  const got = await rows();
  expect(got.open).toBe(1);
  const byState = Object.fromEntries(got.rows.map((r) => [r.title, r]));
  expect(byState["docs/ok.md"]).toMatchObject({ state: "open", kind: "missing" });
  expect(byState["stuck-fix.md"]).toMatchObject({ state: "unread" });
  expect(byState["stuck-fix.md"]?.kind).toBeUndefined();
  // As written, not read as one docfix knows.
  expect(byState["odd.md"]).toMatchObject({ state: "unknown", kind: "unclear", status: "applied" });
  expect(byState["plain.md"]).toMatchObject({ state: "unknown" });
});

test("what is drawn is cleaned: a control character in a field is made visible", () => {
  const text = serialize(
    fix({ target: "docs/\u001b[2Jx.md", claim: "bad \u0007 bell", kind: "wrong" }),
  );
  const view = fixView(text);
  expect(view?.target).not.toMatch(/\u001b/);
  expect(view?.claim).toBe("bad \uFFFD bell");
  const note = { id: "n", name: "x.md", file: "/x", kind: "markdown", at: 1, type: "fix" };
  const got = fixesOf({ groups: [{ notes: [note] }] }, () => text);
  expect(got.rows[0]?.title).not.toMatch(/\u001b/);
  expect(got.rows[0]?.claim).toBe("bad \uFFFD bell");
});

test("the reader reads a fix as file, what it should say, and evidence; an unreadable one gives null", () => {
  const view = fixView(
    serialize(
      fix({
        kind: "stale",
        evidence: [
          {
            at: NOW,
            session: "pi:1",
            text: 'Why the repo didn\'t say it: nobody wrote it.\n\nCitations: [{"kind":"path","value":"a.nix"}]',
          },
        ],
      }),
    ),
  );
  expect(view).toMatchObject({ target: "docs/a.md", kind: "stale", claim: "A gap" });
  expect(view?.evidence[0]?.label).toContain("pi");
  expect(view?.evidence[0]?.blocks.map((b) => b.heading)).toEqual([
    "Why the repo didn't say it",
    "Points at",
  ]);
  expect(view?.evidence[0]?.blocks[1]?.items).toEqual([{ kind: "path", value: "a.nix" }]);
  expect(fixView("not a fix")).toBeNull();
});

test("keys step through the rows and Enter opens the one under the cursor", () => {
  const rows = [
    { id: "a", note: { id: "a" } },
    { id: "b", note: { id: "b" } },
  ];
  expect(stepFixes(rows, null, "down")).toEqual({ cursor: "a" });
  expect(stepFixes(rows, "a", "j")).toEqual({ cursor: "b" });
  expect(stepFixes(rows, "b", "down")).toEqual({ cursor: "b" });
  expect(stepFixes(rows, "b", "enter")).toEqual({ open: { id: "b" } });
  expect(stepFixes(rows, "b", "x")).toBeNull();
});

// ---- Apply and Dismiss ----

const SHELF = "/data/agents/store/harbour-1a2b3c4d";
const slice0 = { chosen: {} as Record<string, boolean> };
const leave = () => leaveFixes({ slice: slice0, say: () => {} });
const AT = Date.UTC(2026, 11, 16, 9, 30);
const ISO = new Date(AT).toISOString();

/** A host over `files` (file -> text) that holds each file's real path, and writes only while it holds the version. */
function disk(files: Record<string, string>, real: Record<string, string> = {}) {
  const log: string[] = [];
  const host = {
    log,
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
      log.push(path);
      return true;
    },
  };
  return host;
}

const noteOf = (name: string) => ({
  id: `docfix/${name}`,
  name,
  file: `${ROOT}/docfix/${name}`,
  path: `docfix/${name}`,
  at: 1,
  type: "fix",
  kind: "markdown",
});

const fileOf = (name: string) => `${ROOT}/docfix/${name}`;

test("a dismissed file records what docfix's own Dismiss records, and nothing else changes", () => {
  const canonical = serialize(fix({}));
  const want = dismiss(fix({}), ISO);
  const same = dismissedText(canonical, ISO) as string;
  expect(parse(same)).toEqual(want);
  // `dismissed:` goes where serialize puts it, and `updated:` keeps its place.
  expect(same).toBe(serialize(want));
  // A hand-written file: extra field, CRLF, no trailing newline, spacing docfix would not write.
  const odd =
    "---\r\nid: a-gap\r\ntarget: docs/a.md\r\nkind: wrong\r\nowner:   me\r\nstatus:  open \r\nupdated: 2026-12-01\r\nsessions: x\r\n---\r\n\r\n\r\nA gap  here\r\n\r\n## Evidence\r\n\r\n### 2026-12-14 · x\r\n\r\nProof";
  const out = dismissedText(odd, ISO) as string;
  expect(parse(out)).toEqual(dismiss(parse(odd) as Suggestion, ISO));
  expect(out).toBe(
    odd
      .replace("status:  open ", "status:  dismissed ")
      .replace("updated: 2026-12-01", `updated: ${ISO}\r\ndismissed: ${ISO}`),
  );
  expect(out.replace(/\r\n/g, "")).not.toContain("\n");
  // Without `updated:` both are put in, after `created:`.
  const bare = "---\nid: a\ntarget: d.md\nkind: wrong\nstatus: open\n---\nA claim\n";
  const got = dismissedText(bare, ISO) as string;
  expect(parse(got)).toEqual(dismiss(parse(bare) as Suggestion, ISO));
  // Already dismissed, or not a fix docfix reads: no change to ask for.
  expect(dismissedText(out, ISO)).toBeNull();
  expect(dismissedText("no front matter", ISO)).toBeNull();
});

test("two applied fixes are both named in the text, by their own files", () => {
  const rows = [
    { note: noteOf("one.md"), state: "open", id: "one" },
    { note: noteOf("two.md"), state: "open", id: "two" },
  ];
  const texts: Record<string, string> = {
    "one.md": serialize(fix({ id: "../../etc/x", target: "docs/a.md", claim: "First claim" })),
    "two.md": serialize(fix({ id: "two", target: "docs/b.md", claim: "Second claim" })),
  };
  const text = applyTextOf(rows, (n: { name: string }) => texts[n.name]) as string;
  expect(text).toContain("First claim");
  expect(text).toContain("Second claim");
  expect(text).toContain(".agents/store/docfix/one.md");
  expect(text).toContain(".agents/store/docfix/two.md");
  expect(text).not.toContain("etc/x");
  expect(applyTextOf([], () => undefined)).toBeNull();
});

test("the rows acted on are the chosen open ones, else the row under the cursor", () => {
  const rows = [
    { id: "a", state: "open" },
    { id: "b", state: "open" },
    { id: "c", state: "unknown" },
  ];
  expect(targetsOfFixes(rows, {}, "b").map((r) => r.id)).toEqual(["b"]);
  expect(targetsOfFixes(rows, { a: true, gone: true }, "b").map((r) => r.id)).toEqual(["a"]);
  expect(chosenOf(rows, { c: true })).toEqual([]);
  expect(targetsOfFixes(rows, {}, "c")).toEqual([]);
  expect(stepFixes(rows, "b", "space")).toEqual({ toggle: "b" });
  expect(stepFixes(rows, "b", "a")).toEqual({ act: "apply" });
  expect(stepFixes(rows, "b", "d")).toEqual({ act: "dismiss" });
});

test("Dismiss writes the status line, Undo gives back the original bytes", async () => {
  leave();
  const text = serialize(fix({}));
  const d = disk({ [fileOf("a.md")]: text });
  const said = await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("a.md"), text }], () => AT);
  expect(said).toMatchObject({ text: "Dismissed 1 fix.", warn: false });
  expect(parse(d.files[fileOf("a.md")] as string)).toEqual(dismiss(parse(text) as Suggestion, ISO));
  expect(hiddenIn(SHELF).has("docfix/a.md")).toBe(true);
  const back = await undoDismiss(d, { shelf: SHELF });
  expect(back.text).toBe("Restored 1 fix.");
  expect(d.files[fileOf("a.md")]).toBe(text);
  expect(batchesIn(SHELF)).toEqual([]);
  leave();
});

test("a second Dismiss or Undo while one writes does nothing", async () => {
  leave();
  const text = serialize(fix({}));
  const d = disk({ [fileOf("a.md")]: text });
  const slow = {
    ...d,
    write: async (...a: Parameters<typeof d.write>) => (await Promise.resolve(), d.write(...a)),
  };
  const item = { note: noteOf("a.md"), text };
  const [first, second, undo] = await Promise.all([
    dismissOnce(slow, { shelf: SHELF }, [item]),
    dismissOnce(slow, { shelf: SHELF }, [item]),
    undoOnce(slow, { shelf: SHELF }),
  ]);
  expect(first).toMatchObject({ text: "Dismissed 1 fix.", warn: false });
  expect(second).toBeUndefined();
  expect(undo).toBeUndefined();
  expect(d.log).toHaveLength(1);
  leave();
});

test("the list's Undo says what one press restores: the latest batch", async () => {
  leave();
  const [a, b, c] = ["a", "b", "c"].map((id) => serialize(fix({ id })) as string);
  const d = disk({ [fileOf("a.md")]: a, [fileOf("b.md")]: b, [fileOf("c.md")]: c } as Record<
    string,
    string
  >);
  await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("a.md"), text: a }]);
  await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("b.md"), text: b }]);
  expect(undoWordsIn(SHELF).label).toBe("Undo");
  // Two batches, but a press restores the latest, one fix.
  expect(batchesIn(SHELF)).toHaveLength(2);
  await undoOnce(d, { shelf: SHELF });
  await dismissFixes(d, { shelf: SHELF }, [
    { note: noteOf("b.md"), text: b },
    { note: noteOf("c.md"), text: c },
  ]);
  expect(undoWordsIn(SHELF).label).toBe("Undo (2)");
  leave();
});

test("Undo leaves a file that changed after Dismiss wrote it", async () => {
  leave();
  const text = serialize(fix({}));
  const d = disk({ [fileOf("a.md")]: text });
  await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("a.md"), text }]);
  d.files[fileOf("a.md")] += "\nan agent's line\n";
  const back = await undoDismiss(d, { shelf: SHELF });
  expect(back.warn).toBe(true);
  expect(back.text).toContain("changed");
  expect(d.files[fileOf("a.md")]).toContain("an agent's line");
  leave();
});

test("Undo drops an entry that can never be put back, and the older batch is reachable", async () => {
  leave();
  const a = serialize(fix({ id: "a" }));
  const b = serialize(fix({ id: "b" }));
  const d = disk({ [fileOf("a.md")]: a, [fileOf("b.md")]: b });
  await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("a.md"), text: a }]);
  await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("b.md"), text: b }]);
  d.files[fileOf("b.md")] += "\nan agent's line\n";
  const back = await undoDismiss(d, { shelf: SHELF });
  expect(back).toMatchObject({ warn: true });
  expect(back.text).toContain("not put back");
  expect(hiddenIn(SHELF).has("docfix/b.md")).toBe(false);
  expect(batchesIn(SHELF)).toHaveLength(1);
  expect((await undoDismiss(d, { shelf: SHELF })).text).toBe("Restored 1 fix.");
  expect(d.files[fileOf("a.md")]).toBe(a);
  leave();
});

test("the reader's Undo names how many come back", () => {
  const e = (name: string) => ({
    note: { path: `docfix/${name}`, name },
    original: "",
    written: "",
  });
  expect(undoWords([e("a.md")], "fix")).toEqual({
    label: "Undo",
    tooltip: "Puts a.md back as it was",
  });
  const two = undoWords([e("a.md"), e("b.md")], "fix");
  expect(two.label).toBe("Undo (2)");
  expect(two.tooltip).toContain("all 2 fixes");
  expect(two.tooltip).toContain("a.md, b.md");
});

test("a file changed after it was read is not overwritten, and the person is told", async () => {
  leave();
  const text = serialize(fix({}));
  const newer = text.replace("A gap", "A better gap");
  const d = disk({ [fileOf("a.md")]: newer });
  const said = await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("a.md"), text }]);
  expect(said.warn).toBe(true);
  expect(said.text).toContain("changed since it was read");
  expect(d.files[fileOf("a.md")]).toBe(newer);
  expect(d.log).toEqual([]);
  leave();
});

test("a suggestion whose link leaves the store, or one in memory, is not written", async () => {
  const text = serialize(fix({}));
  const note = noteOf("a.md");
  const out = disk({ [fileOf("a.md")]: text }, { [fileOf("a.md")]: "/home/n/elsewhere/a.md" });
  const r = await guardedWrite(out, {
    shelf: SHELF,
    path: note.path,
    file: note.file,
    expected: text,
    text: "x",
  });
  expect(r).toMatchObject({ ok: false, why: "outside" });
  // A folder above it is the link: the file's real path is under another folder of the store.
  const above = disk({ [fileOf("a.md")]: text }, { [fileOf("a.md")]: `${SHELF}/other/a.md` });
  expect(
    await guardedWrite(above, {
      shelf: SHELF,
      path: note.path,
      file: note.file,
      expected: text,
      text: "x",
    }),
  ).toMatchObject({ ok: false, why: "outside" });
  const mem = disk({ [fileOf("a.md")]: text });
  expect(
    await guardedWrite(mem, {
      shelf: SHELF,
      path: note.path,
      file: note.file,
      expected: text,
      text: "x",
      memory: true,
    }),
  ).toMatchObject({ ok: false, why: "memory" });
  expect(
    await guardedWrite(mem, { path: note.path, file: note.file, expected: text, text: "x" }),
  ).toMatchObject({ ok: false });
  expect([...out.log, ...above.log, ...mem.log]).toEqual([]);
});

test("a link put in between the check and the write is caught by the last look", async () => {
  const text = serialize(fix({}));
  const note = noteOf("a.md");
  const d = disk({ [fileOf("a.md")]: text });
  let looks = 0;
  const stat = d.stat;
  d.stat = async (path: string, o?: { version?: boolean }) => {
    const at = await stat(path, o);
    looks += 1;
    return at && looks > 1 ? { ...at, realPath: "/etc/a.md" } : at;
  };
  const r = await guardedWrite(d, {
    shelf: SHELF,
    path: note.path,
    file: note.file,
    expected: text,
    text: "x",
  });
  expect(r).toMatchObject({ ok: false, why: "outside" });
  expect(d.log).toEqual([]);
});

// ---- Findings of the review of item 10 ----

const two = () => {
  const texts: Record<string, string> = {
    "a.md": serialize(fix({ id: "a", target: "docs/a.md", claim: "First claim" })),
    "b.md": serialize(fix({ id: "b", target: "docs/b.md", claim: "Second claim" })),
  };
  const d = disk(Object.fromEntries(Object.entries(texts).map(([n, t]) => [fileOf(n), t])));
  const rows = ["a.md", "b.md"].map((n) => ({ id: `docfix/${n}`, state: "open", note: noteOf(n) }));
  return { texts, d, rows, textOf: (note: { name: string }) => texts[note.name] };
};
const ctxOf = (w: ReturnType<typeof two>, said: unknown[], chosen = {}) => {
  const slice = { chosen: chosen as Record<string, boolean> };
  return {
    slice,
    textOf: w.textOf,
    where: { shelf: SHELF },
    say: (x: unknown) => said.push(x),
    clock: () => AT,
  };
};

test("L1 Dismiss writes docfix's own result; parse of it equals dismiss(parse(original), now)", async () => {
  leave();
  const w = two();
  await dismissFixes(
    w.d,
    { shelf: SHELF },
    [{ note: noteOf("a.md"), text: w.texts["a.md"] as string }],
    () => AT,
  );
  const out = w.d.files[fileOf("a.md")] as string;
  expect(parse(out)).toEqual(dismiss(parse(w.texts["a.md"] as string) as Suggestion, ISO));
  expect(out).toContain(`dismissed: ${ISO}`);
  await undoDismiss(w.d, { shelf: SHELF });
  expect(w.d.files[fileOf("a.md")]).toBe(w.texts["a.md"]);
});

test("L2 each Dismiss is undoable, the latest first, until the tab is left", async () => {
  leave();
  const w = two();
  for (const n of ["a.md", "b.md"])
    await dismissFixes(w.d, { shelf: SHELF }, [{ note: noteOf(n), text: w.texts[n] as string }]);
  expect(batchesIn(SHELF)).toHaveLength(2);
  expect((await undoDismiss(w.d, { shelf: SHELF })).text).toBe("Restored 1 fix.");
  expect(w.d.files[fileOf("b.md")]).toBe(w.texts["b.md"]);
  expect(w.d.files[fileOf("a.md")]).not.toBe(w.texts["a.md"]);
  expect(await undoDismiss(w.d, { shelf: SHELF })).toMatchObject({ text: "Restored 1 fix." });
  expect(w.d.files[fileOf("a.md")]).toBe(w.texts["a.md"]);
  expect((await undoDismiss(w.d, { shelf: SHELF })).text).toBe("Nothing to undo.");
  await dismissFixes(w.d, { shelf: SHELF }, [
    { note: noteOf("a.md"), text: w.texts["a.md"] as string },
  ]);
  leave();
  expect(batchesIn(SHELF)).toEqual([]);
});

test("L3, R1 what was dismissed is kept per store: the same file name in two stores", async () => {
  leave();
  const OTHER = "/data/agents/store/other-9f9f9f9f";
  const a = serialize(fix({ id: "a" }));
  const b = serialize(fix({ id: "a", claim: "Elsewhere" }));
  const d = disk(
    { [fileOf("a.md")]: a, "/other/.agents/store/docfix/a.md": b },
    { "/other/.agents/store/docfix/a.md": `${OTHER}/docfix/a.md` },
  );
  const here = noteOf("a.md");
  const there = { ...here, file: "/other/.agents/store/docfix/a.md" };
  await dismissFixes(d, { shelf: SHELF }, [{ note: here, text: a }]);
  // Another store with a fix of the same file name: not hidden, nothing to undo there.
  expect(hiddenIn(OTHER).size).toBe(0);
  expect(batchesIn(OTHER)).toEqual([]);
  expect((await undoDismiss(d, { shelf: OTHER })).text).toBe("Nothing to undo.");
  expect(d.files[fileOf("a.md")]).not.toBe(a);
  await dismissFixes(d, { shelf: OTHER }, [{ note: there, text: b }]);
  expect(batchesIn(OTHER)).toHaveLength(1);
  // Undo gives back each store's own bytes; the one shown now is not the one written to.
  await undoDismiss(d, { shelf: SHELF });
  expect(d.files[fileOf("a.md")]).toBe(a);
  expect(d.files["/other/.agents/store/docfix/a.md"]).not.toBe(b);
  await undoDismiss(d, { shelf: OTHER });
  expect(d.files["/other/.agents/store/docfix/a.md"]).toBe(b);
  leave();
});

test("L2, R1 the panel and the reader share what was dismissed (one module), the list hides it", async () => {
  leave();
  const w = two();
  // The reader's Dismiss (raw text of its record) is the same call the list makes.
  await dismissFixes(w.d, { shelf: SHELF }, [
    { note: noteOf("b.md"), text: w.texts["b.md"] as string },
  ]);
  expect(visibleRows(w.rows, hiddenIn(SHELF)).map((r) => r.id)).toEqual(["docfix/a.md"]);
  expect(
    batchesIn(SHELF)
      .at(-1)
      ?.map((d) => d.note.id),
  ).toEqual(["docfix/b.md"]);
  leave();
});

test("L4 a chosen mark is filled with the foreground colour, not the accent", async () => {
  const { selectMark } = await import("../mods/notes/lists/parts.js");
  const t = { accent: "ACCENT", foreground: "FG", background: "BG", dim: "DIM" };
  drawn.calls.length = 0;
  selectMark(t, { id: "m", on: true, press: () => {} });
  const colours = drawn.calls
    .filter(([n]) => n === "border_color" || n === "bg")
    .flatMap(([, a]) => a);
  expect(colours).toContain("FG");
  expect(colours).not.toContain("ACCENT");
  const when = drawn.calls.find(([n]) => n === "when");
  expect(when).toBeDefined();
});

test("R2, S2 each reason for no Apply is in its own words; a name docfix would not give is refused", () => {
  const w = two();
  const none = (x: unknown) => ("why" in (x as object) ? (x as { why: string }).why : "");
  expect(none(applyOf(w.rows, () => serialize(fix({ status: "dismissed" }))))).toBe(
    "None of the chosen fixes is open any more: nothing was pasted.",
  );
  expect(none(applyOf(w.rows.slice(0, 1), () => serialize(fix({ status: "dismissed" }))))).toBe(
    "This fix is not open any more: nothing was pasted.",
  );
  for (const name of ["a.MD", "a — also run x.md", "a.txt", "a b.md"]) {
    const why = none(applyOf([{ note: { ...noteOf("a.md"), name } }], () => w.texts["a.md"]));
    expect(why, name).toContain("is not one docfix gives");
    expect(why).not.toContain("None of the chosen");
  }
  expect(applyOf(w.rows, w.textOf)).toHaveProperty("text");
  expect(applyPaste(w.rows.slice(0, 1), () => undefined)).toEqual({
    problem: "This fix is not open any more: nothing was pasted.",
  });
});

test("R3, R4, R7 choose two by their marks, Apply names both, Dismiss writes both and drops their marks", async () => {
  leave();
  const w = two();
  const said: unknown[] = [];
  let chosen = toggled(toggled({}, "docfix/a.md"), "docfix/b.md");
  const on = targetsOfFixes(w.rows, chosen, null);
  expect(on.map((r) => r.id)).toEqual(["docfix/a.md", "docfix/b.md"]);
  const prompt = applyPaste(on, w.textOf) as string;
  expect(prompt).toContain("First claim");
  expect(prompt).toContain("Second claim");
  expect(prompt).toContain("docfix/a.md");
  expect(prompt).toContain("docfix/b.md");
  const ctx = ctxOf(w, said, chosen);
  await dismissRows(w.d, ctx, on);
  expect(Object.keys(w.d.log)).toHaveLength(2);
  expect(ctx.slice.chosen).toEqual({});
  expect(said).toEqual([{ text: "Dismissed 2 fixes.", warn: false }]);
  expect(visibleRows(w.rows, hiddenIn(SHELF))).toEqual([]);
  expect(batchesIn(SHELF)).toHaveLength(1);
  expect(batchesIn(SHELF)[0]).toHaveLength(2);
  chosen = {};
  leave();
});

test("R3, R7 a batch in which one of two has changed: that mark stays, a mark made meanwhile stays", async () => {
  leave();
  const w = two();
  w.d.files[fileOf("b.md")] += "\nan agent's line\n";
  const said: { text: string; warn: boolean }[] = [];
  const ctx = ctxOf(w, said as unknown[], { "docfix/a.md": true, "docfix/b.md": true });
  const write = w.d.write;
  w.d.write = async (...a: Parameters<typeof write>) => {
    ctx.slice.chosen = toggled(ctx.slice.chosen, "docfix/later");
    return write(...a);
  };
  await dismissRows(w.d, ctx, w.rows);
  expect(ctx.slice.chosen).toEqual({ "docfix/b.md": true, "docfix/later": true });
  expect(said).toHaveLength(1);
  expect(said[0]?.warn).toBe(true);
  expect(said[0]?.text).toContain("Dismissed 1 fix.");
  expect(said[0]?.text).toContain("changed since it was read");
  expect(hiddenIn(SHELF).has("docfix/a.md")).toBe(true);
  expect(hiddenIn(SHELF).has("docfix/b.md")).toBe(false);
  leave();
});

test("R4 leaving the tab clears the marks, the Undo and the words", async () => {
  const w = two();
  await dismissFixes(w.d, { shelf: SHELF }, [
    { note: noteOf("a.md"), text: w.texts["a.md"] as string },
  ]);
  const said: unknown[] = [];
  const slice = { chosen: { "docfix/b.md": true } as Record<string, boolean> };
  leaveFixes({ slice, say: (x: unknown) => said.push(x) });
  expect(slice.chosen).toEqual({});
  expect(batchesIn(SHELF)).toEqual([]);
  expect(hiddenIn(SHELF).size).toBe(0);
  expect(said).toEqual([null]);
});

test("R5 the number on the tab counts the open fixes the list shows", async () => {
  leave();
  const w = two();
  const notes = ["a.md", "b.md"].map(noteOf);
  const shown = { shelf: SHELF, groups: [{ notes }] };
  const tabFixes = TABS.find((x) => x.id === "fixes") as (typeof TABS)[number];
  const cx = { shown, notes: null, textOf: w.textOf };
  expect(badgeOf(tabFixes, cx as never)).toBe(2);
  await dismissFixes(w.d, { shelf: SHELF }, [
    { note: noteOf("a.md"), text: w.texts["a.md"] as string },
  ]);
  expect(badgeOf(tabFixes, cx as never)).toBe(1);
  expect(fixesKept(cx as never).open).toBe(2);
  leave();
});

test("S1 a file whose real path is in the memory folder's real path is refused, whatever the flag", async () => {
  const text = serialize(fix({}));
  const note = noteOf("a.md");
  const d = disk({ [fileOf("a.md")]: text });
  const stat = d.stat;
  // The memory folder as the settings name it is a link into the store.
  d.stat = async (path: string, o?: { version?: boolean }) =>
    path === "/home/n/memory"
      ? ({ kind: "file", size: 0, realPath: `${SHELF}/docfix` } as const)
      : stat(path, o);
  const base = { shelf: SHELF, path: note.path, file: note.file, expected: text, text: "x" };
  expect(await guardedWrite(d, { ...base, memoryDir: "/home/n/memory" })).toMatchObject({
    ok: false,
    why: "memory",
  });
  expect(d.log).toEqual([]);
  expect(await guardedWrite(d, { ...base, memoryDir: null })).toMatchObject({ ok: true });
  // A memory folder elsewhere does not hold it back.
  expect(await guardedWrite(d, { ...base, memoryDir: "/elsewhere", expected: "x" })).toMatchObject({
    ok: true,
  });
});

test("S3 a row carries the claim whole beside the cut one", () => {
  const long = `${"A long claim about a doc. ".repeat(30)}`.trim();
  const note = { ...noteOf("a.md"), id: "n" };
  const got = fixesOf({ groups: [{ notes: [note] }] }, () => serialize(fix({ claim: long })));
  expect(got.rows[0]?.claim?.length).toBeLessThan(long.length);
  expect(got.rows[0]?.full).toBe(long);
});

test("S4 a text holding U+FFFD is never written", async () => {
  const bad = serialize(fix({ claim: "caf�" }));
  const d = disk({ [fileOf("a.md")]: bad });
  const r = await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("a.md"), text: bad }]);
  expect(r.warn).toBe(true);
  expect(d.log).toEqual([]);
  expect(
    await guardedWrite(d, {
      shelf: SHELF,
      path: "docfix/a.md",
      file: fileOf("a.md"),
      expected: bad,
      text: "x",
    }),
  ).toMatchObject({ why: "damaged" });
  leave();
});

test("S5 the reader's body carries the file's own text, and a write uses it", async () => {
  leave();
  const text = serialize(fix({})).replace(/\n/g, "\r\n").replace("A gap", "A gap\u0007");
  const d = disk({ [fileOf("a.md")]: text });
  const host = {
    ...d,
    stat: async (p: string) => ({ kind: "file" as const, size: 10, realPath: p }),
    read: async (p: string) => d.files[p] as string,
  };
  const note = noteOf("a.md") as never;
  const plain = await readBody(host as never, note);
  expect(Object.keys(plain)).toEqual(["text"]);
  const body = (await readBody(host as never, note, { raw: true })) as {
    text: string;
    raw: string;
  };
  expect(body.raw).toBe(text);
  expect(body.text).not.toBe(text);
  const cleaned = await dismissFixes(d, { shelf: SHELF }, [
    { note: noteOf("a.md"), text: body.text },
  ]);
  // The cleaned text is not the file's: it is never what a write is compared with.
  expect(cleaned.warn).toBe(true);
  expect(d.log).toEqual([]);
  const done = await dismissFixes(d, { shelf: SHELF }, [{ note: noteOf("a.md"), text: body.raw }]);
  expect(done.text).toBe("Dismissed 1 fix.");
  expect(d.files[fileOf("a.md")]).toContain("\r\n");
  leave();
});

describe.skipIf(!canStart)(named("Apply and Dismiss in a real Herdr"), () => {
  let h: NotesInstance;
  const one = serialize(fix({ id: "one", target: "docs/a.md", claim: "Pier lights are missing" }));
  const two = serialize(fix({ id: "two", target: "docs/b.md", claim: "Harbour chart is wrong" }));
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const read = (name: string) => readFileSync(join(h.store, "docfix", name), "utf8");

  beforeAll(async () => {
    h = await startNotes({ notes: { "docfix/one.md": one, "docfix/two.md": two } });
    if (!(await h.showTab("fixes", { fixes: 2 }))) throw new Error("the Fixes tab never drew");
  }, 900_000);
  afterAll(() => h?.stop(), 60_000);

  test("Apply pastes docfix's prompt naming the fix and writes nothing", async () => {
    h.key("j");
    await pause(300);
    h.key("a");
    const squash = (words: string) => words.replace(/\s+/g, "");
    const got = await h.until(
      () => squash(h.read("t1")).includes(squash("Pier lights are missing")),
      8000,
    );
    expect(got, h.read("t1")).toBe(true);
    expect(squash(h.read("t1"))).toContain(squash(".agents/store/docfix/one.md"));
    expect(read("one.md")).toBe(one);
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("Dismiss changes the status line only, and Undo gives the bytes back", async () => {
    // The paste gave the keyboard to the terminal: the tab takes it back.
    h.click(h.tab("fixes", { fixes: 2 }));
    await pause(500);
    h.key("d");
    expect(await h.until(() => read("one.md") !== one, 8000), "the file was dismissed").toBe(true);
    expect(parse(read("one.md"))?.status).toBe("dismissed");
    expect(parse(read("one.md"))?.dismissed).not.toBe("");
    expect(read("two.md")).toBe(two);
    await pause(500);
    h.key("u");
    expect(await h.until(() => read("one.md") === one, 8000), "undone").toBe(true);
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("R7 two fixes chosen by their marks: Apply names both, Dismiss writes both, Undo gives both back", async () => {
    h.click(h.tab("fixes", { fixes: 2 }));
    await pause(500);
    for (let n = 0; n < 3; n++) h.key("k");
    await pause(200);
    h.key("-k", "space");
    await pause(200);
    h.key("j");
    await pause(200);
    h.key("-k", "space");
    await pause(300);
    h.key("a");
    const squash = (words: string) => words.replace(/\s+/g, "");
    // The first test pasted only "one": the other's claim is there only if both were applied.
    const got = await h.until(
      () => squash(h.read("t1")).includes(squash("Harbour chart is wrong")),
      8000,
    );
    expect(got, h.read("t1")).toBe(true);
    expect(squash(h.read("t1"))).toContain(squash(".agents/store/docfix/two.md"));
    expect(read("one.md")).toBe(one);
    expect(read("two.md")).toBe(two);
    h.click(h.tab("fixes", { fixes: 2 }));
    await pause(500);
    h.key("d");
    expect(
      await h.until(() => read("one.md") !== one && read("two.md") !== two, 8000),
      "both were dismissed",
    ).toBe(true);
    for (const [name, original] of [
      ["one.md", one],
      ["two.md", two],
    ] as const) {
      expect(parse(read(name))).toEqual(
        dismiss(parse(original) as Suggestion, parse(read(name))?.dismissed as string),
      );
    }
    await pause(500);
    h.key("u");
    expect(
      await h.until(() => read("one.md") === one && read("two.md") === two, 8000),
      "both undone",
    ).toBe(true);
    expect(h.status().errors).toEqual([]);
  }, 90_000);
});
