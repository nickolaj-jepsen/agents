import { afterEach, beforeEach, expect, test } from "vitest";
import { serialize, type Suggestion } from "@agents/docfix/docfix.ts";
import { createController, store } from "../mods/notes/controller.js";
import { createNotes } from "../mods/notes/work.js";
import { TABS, badgeOf, firstTab } from "../mods/notes/tabs.js";
import { fixView, fixesOf, openBadge, stepFixes } from "../mods/notes/lists/fixes.pure.js";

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
