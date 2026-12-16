import { beforeEach, expect, test } from "vitest";
import { MAX_READ_BYTES } from "@agents/notes/hand.ts";
import { TYPES } from "@agents/notes/catalog.ts";
import { createController, createPanel, store } from "../mods/notes/controller.js";
import { createNotes } from "../mods/notes/work.js";
import {
  groupsOfHits,
  newJob,
  rangesOf,
  scanNote,
  sayOf,
  snippetOf,
  stepRow,
} from "../mods/notes/lists/search.pure.js";

// The search over every note: it matches a note's path, title and text as the catalogue read them
// (reading only what the catalogue lacks), in slices between awaits, and the view groups what it
// has by kind. The steps are the real ones over a fake host; what a store holds is invented.

type Note = { id: string; name: string; file: string; at: number; path: string; type: string };
type Hit = {
  note: Note;
  path: string;
  where: "name" | "content";
  snippet?: string;
  ranges: { start: number; end: number }[];
};
type Job = {
  query: string;
  hits: Hit[];
  scanned: number;
  left: number;
  held: boolean;
  reading: number;
  total: number;
  done: boolean;
  stamp: number;
};
type Group = { type: string; label: string; rows: { id: string; note: Note; hit: Hit }[] };
type Panel = { query: string; hits: Job | null; asked: unknown; cursor: string | null };

const HOME = "/home/n";
const REPO = "/repo";
const STORE = `${REPO}/.agents/store`;
const MEMORY = `${HOME}/.claude/projects/-repo/memory`;
const T0 = 1_000_000;

beforeEach(() => {
  // The module-level store is shared by every copy of the mod: each test starts from a restart.
  Object.assign(store, {
    key: null,
    at: 0,
    loading: null,
    feeding: false,
    watched: null,
    shelf: null,
    open: false,
    error: null,
    rev: null,
  });
});

const groupsOf = (job: Job) => groupsOfHits(job as never) as Group[];

/** A store of `files` (paths below it, in `dirs`), the way Herdr lists and reads it. */
function world(files: Record<string, string>, { gate = {} as Record<string, Promise<void>> } = {}) {
  const reads: string[] = [];
  const tree: Record<string, { name: string; kind: "file" | "dir"; mtimeMs: number }[]> = {};
  const all: Record<string, string> = {};
  let n = 0;
  for (const [path, text] of Object.entries(files)) {
    const full = path.startsWith("memory/") ? `${MEMORY}/${path.slice(7)}` : `${STORE}/${path}`;
    all[full] = text;
    const parts = full.split("/");
    const name = parts.pop() as string;
    const folder = parts.join("/");
    (tree[folder] ??= []).push({ name, kind: "file", mtimeMs: T0 - 1000 - n++ });
  }
  for (const folder of Object.keys(tree)) {
    // Every folder below the store is listed in its parent.
    let at = folder;
    while (at.startsWith(STORE) && at !== STORE) {
      const parent = at.slice(0, at.lastIndexOf("/"));
      const name = at.slice(parent.length + 1);
      if (!tree[parent]?.some((e) => e.name === name))
        (tree[parent] ??= []).push({ name, kind: "dir", mtimeMs: 0 });
      at = parent;
    }
  }
  const link = [
    `root\t${REPO}`,
    `main\t${REPO}`,
    "id\tshop-1a2b3c4d",
    `store\t${STORE}`,
    "state\tok",
  ];
  const host = {
    run: async (argv: string[]) =>
      argv[0] === "sh" && argv[1] === "-c"
        ? { exitCode: 0, stdout: `${link.join("\n")}\n` }
        : { exitCode: 0, stdout: "" },
    list: async (folder: string) => tree[folder] ?? [],
    stat: async (path: string) =>
      path in all
        ? { kind: "file" as const, size: (all[path] as string).length, realPath: path }
        : path in tree || path.endsWith("/.agents/store")
          ? { kind: "dir" as const, size: 0, realPath: path }
          : undefined,
    read: async (path: string) => {
      reads.push(path);
      await gate[path];
      if (!(path in all)) throw new Error("no such file");
      return all[path] as string;
    },
    env: async (name: string) => (name === "HOME" ? HOME : undefined),
    platform: async () => "linux" as const,
  };
  const pending: Promise<void>[] = [];
  const sleeps = { count: 0 };
  let ticks = 0;
  const notes = createNotes({
    host,
    home: HOME,
    env: async () => ({ HOME, XDG_DATA_HOME: "/data" }),
    clock: () => T0,
  });
  // Every call to the controller's clock is a millisecond: a slice ends after a few notes.
  const controller = createController({
    notes: () => notes,
    followed: () => ({ cwd: REPO, machine: null }),
    openTab: () => false,
    share: () => {},
    clock: () => T0 + ticks++,
  });
  const cx = {
    sleep: async () => {
      sleeps.count += 1;
    },
    notify: () => {},
  };
  const spawn = (work: (cx: unknown) => Promise<void>) => {
    pending.push(work(cx));
  };
  const settle = async () => {
    for (let pass = 0; pass < 40; pass++) {
      const running = pending.splice(0, pending.length);
      if (!running.length) return;
      await Promise.all(running);
    }
  };
  const panel = createPanel() as unknown as Panel;
  return {
    reads,
    sleeps,
    panel,
    notes,
    controller,
    spawn,
    settle,
    /** The tab's first look, and the catalogue reading what the load found (unless `read` is false). */
    async open({ read = true } = {}) {
      controller.tick(spawn);
      await settle();
      if (read) {
        controller.catalogue(spawn);
        await settle();
      }
    },
    async search(query: string) {
      panel.query = query;
      controller.find(spawn, panel as never);
      await settle();
      return panel.hits as Job;
    },
  };
}

const pathsOf = (job: Job) => job.hits.map((hit) => hit.path).sort();

test("a word found only in a doc fix's claim lands in the fix group, under the fix's own title", async () => {
  const fix = [
    "---",
    "id: readme--the-port-is-wrong",
    "target: README.md:12",
    "kind: wrong",
    "status: open",
    "---",
    "",
    "The harbour port is 8080, not 80.",
    "",
    "## Evidence",
    "",
    "Seen in the config.",
  ].join("\n");
  const w = world({
    "docfix/readme--the-port-is-wrong.md": fix,
    "plans/other.md": "# Other plan\n\nNothing to see.\n",
  });
  await w.open();
  const job = await w.search("HARBOUR");
  const groups = groupsOf(job);
  expect(groups.map((g) => [g.type, g.label, g.rows.length])).toEqual([["fix", "Doc fixes", 1]]);
  const row = (groups[0] as Group).rows[0] as Group["rows"][number];
  expect(w.notes.entry(row.note).title).toBe("Fix README.md:12");
  expect(row.hit.snippet).toBe("The harbour port is 8080, not 80.");
  expect(job.done).toBe(true);
});

test("a match in the 700th of 779 notes is found, and nothing is left out without being said", async () => {
  const files: Record<string, string> = {};
  for (let i = 0; i < 779; i++)
    files[`plans/n${String(i).padStart(3, "0")}.md`] = `# Plan ${i}\n\nfiller\n`;
  files["plans/n699.md"] = "# Plan 699\n\nThe zeppelin is late.\n";
  const w = world(files);
  await w.open();
  const job = await w.search("zeppelin");
  expect(pathsOf(job)).toEqual(["plans/n699.md"]);
  expect(job.scanned).toBe(779);
  expect(job.left).toBe(0);
  expect(job.held).toBe(false);
  expect(sayOf(job as never)).toBe("");
  // It went in slices: Herdr draws between them.
  expect(w.sleeps.count).toBeGreaterThan(10);
});

test("each kind shows the matching line with its words marked, groups in the catalogue's order", async () => {
  const body = (title: string) => `# ${title}\n\nA lantern hangs at the end of the pier.\n`;
  const w = world({
    "memory/MEMORY.md": body("Memory"),
    "loose.md": body("Loose"),
    "plans/p/HANDOFF.md": body("Handoff"),
    "reports/r.md": body("Report"),
    "ideas/i.md": body("Ideas"),
    "findings/f.md": body("Findings"),
    "docfix/x.md": "---\ntarget: a.md:1\nkind: stale\nstatus: open\n---\n\nThe lantern is gone.\n",
  });
  await w.open();
  const job = await w.search("Lantern");
  const groups = groupsOf(job);
  const order = TYPES.map((t) => t.type);
  expect(groups.map((g) => g.type)).toEqual(
    order.filter((t) => ["plan", "report", "idea", "finding", "fix", "note", "memory"].includes(t)),
  );
  expect(groups.every((g) => g.rows.length === 1)).toBe(true);
  for (const group of groups) {
    const hit = (group.rows[0] as Group["rows"][number]).hit;
    expect(hit.snippet).toMatch(/lantern/i);
    const [range] = hit.ranges;
    expect((hit.snippet as string).slice(range?.start, range?.end).toLowerCase()).toBe("lantern");
  }
});

test("a match in the title or the name ranks before one in the text", async () => {
  const w = world({
    "plans/old-lantern/HANDOFF.md": "# The lantern plan\n\nBody.\n",
    "plans/new.md": "# Newer plan\n\nThis one mentions the lantern in its text.\n",
  });
  await w.open();
  const rows = (groupsOf(await w.search("lantern"))[0] as Group).rows;
  expect(rows.map((r) => [r.hit.path, r.hit.where])).toEqual([
    ["plans/old-lantern/HANDOFF.md", "name"],
    ["plans/new.md", "content"],
  ]);
});

test("a note that cannot be read, or is over the limit, is counted and still found by its name", async () => {
  const w = world({
    "plans/lantern-big.md": `# Big\n${"x".repeat(MAX_READ_BYTES + 10)}`,
    "plans/fine.md": "# Fine\n\nlantern\n",
  });
  await w.open();
  const job = await w.search("lantern");
  expect(job.left).toBe(1);
  expect(job.held).toBe(true);
  expect(sayOf(job as never)).toContain("1 note left out");
  expect(pathsOf(job)).toEqual(["plans/fine.md", "plans/lantern-big.md"]);
});

test("while notes are still being read the search shows what it has and says it is still reading", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const w = world(
    {
      "plans/a.md": "# A\n\nlantern here\n",
      "plans/b.md": "# B\n\nlantern there\n",
    },
    { gate: { [`${STORE}/plans/b.md`]: held } },
  );
  await w.open({ read: false });
  w.controller.catalogue(w.spawn);
  await new Promise((resolve) => setTimeout(resolve, 5));
  w.panel.query = "lantern";
  w.controller.find(w.spawn, w.panel as never);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const job = w.panel.hits as Job;
  expect(job.done).toBe(false);
  expect(job.reading).toBeGreaterThan(0);
  expect(sayOf(job as never)).toMatch(/^Still reading/);
  expect(pathsOf(job)).toEqual(["plans/a.md"]);
  release();
  await w.settle();
  expect(job.done).toBe(true);
  expect(pathsOf(job)).toEqual(["plans/a.md", "plans/b.md"]);
});

test("a new letter drops the search that runs for the old query; a second query reads no file again", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const w = world(
    { "plans/a.md": "# A\n\nlantern here\n", "plans/b.md": "# B\n\nlanterns there\n" },
    { gate: { [`${STORE}/plans/b.md`]: held } },
  );
  await w.open({ read: false });
  w.panel.query = "lant";
  w.controller.find(w.spawn, w.panel as never);
  const first = w.panel.hits as Job;
  await new Promise((resolve) => setTimeout(resolve, 5));
  w.panel.query = "lanter";
  w.controller.find(w.spawn, w.panel as never);
  const second = w.panel.hits as Job;
  expect(second).not.toBe(first);
  release();
  await w.settle();
  expect(w.panel.hits).toBe(second);
  expect(second.query).toBe("lanter");
  expect(second.done).toBe(true);
  // The first one stopped: it is not completed and is not drawn.
  expect(first.done).toBe(false);
  const reads = w.reads.length;
  await w.search("lanterns");
  expect(w.reads.length).toBe(reads);
});

test("what is typed is plain text, never a pattern, and case is not told apart", async () => {
  const w = world({ "plans/a.md": "# A\n\nprice (a.c) and abc and [x]\n" });
  await w.open();
  expect(pathsOf(await w.search("a.c)"))).toEqual(["plans/a.md"]);
  expect(pathsOf(await w.search("(a.c"))).toEqual(["plans/a.md"]);
  expect(pathsOf(await w.search("a.*c"))).toEqual([]);
  expect(pathsOf(await w.search("[x"))).toEqual(["plans/a.md"]);
  expect(pathsOf(await w.search("PRICE"))).toEqual(["plans/a.md"]);
  expect(rangesOf("Abc abc", "abc")).toEqual([
    { start: 0, end: 3 },
    { start: 4, end: 7 },
  ]);
});

test("a long line is cut around the match, indent taken off", () => {
  const row = `${"a".repeat(300)} the answer is 42 ${"b".repeat(300)}`;
  const snippet = snippetOf(`${row}\n`, row.indexOf("answer"), 6);
  expect(snippet).toContain("the answer is 42");
  expect(snippet.startsWith("…") && snippet.endsWith("…")).toBe(true);
  expect(snippet.length).toBeLessThan(70);
  expect(snippetOf("  1. Retry with backoff at once.\n", 17, 7)).toBe(
    "1. Retry with backoff at once.",
  );
});

test("the arrows walk the results from the first, and stop at the ends", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  expect(stepRow(rows, null, "down")).toBe("a");
  expect(stepRow(rows, "a", "down")).toBe("b");
  expect(stepRow(rows, "c", "down")).toBe("c");
  expect(stepRow(rows, "a", "up")).toBe("a");
  expect(stepRow(rows, "b", "x")).toBeNull();
  expect(stepRow([], null, "down")).toBeNull();
});

test("the snippet is the matched line after a letter whose lower case is longer, and keeps a long needle's start", () => {
  const job = newJob("needle", "k", 1);
  const note = { id: "g:a.md", name: "a.md", path: "a.md" };
  const text = `${"İ".repeat(10)}\n${"x".repeat(10)}\nfoo needle bar\nline3`;
  scanNote(job, note, { needle: "needle", entry: { title: "T" }, text, status: "read" });
  expect((job.hits as any[])[0]?.snippet).toBe("foo needle bar");
  expect((job.hits as any[])[0]?.ranges).toEqual([{ start: 4, end: 10 }]);
  const long = "w".repeat(80);
  expect(snippetOf(`${"a ".repeat(40)}${long}`, 80, long.length).startsWith("…w")).toBe(true);
});
