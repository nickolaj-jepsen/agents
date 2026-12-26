import { afterEach, beforeEach, expect, test } from "vitest";
import { EVERY, POLL, WATCH_AGAIN, createController, store } from "../mods/notes/controller.ts";
import { READS, READ_TIMEOUT, RETRY, createCatalog, createNotes } from "../mods/notes/work.ts";
import { TABS, badgeOf, firstTab, listShown } from "../mods/notes/tabs.ts";
import {
  CHIP_GAP,
  FILTERS,
  chipLines,
  chipWidth,
  periodOf,
  recentOf,
} from "../mods/notes/lists/recent.pure.ts";
import { FILTER_WIDTH, TAB_GAP, TAB_INSET, TAB_PAD, tabWidth } from "../mods/notes/ui.ts";
import { reportsOf } from "../mods/notes/lists/reports.pure.ts";

// The catalogue as the Notes tab runs it: every note's type and title, read once for each time it
// is written, with bounded reads, and the Recent list over it. The steps are the real ones
// (`work.js`, `controller.js`) over a fake host; fixtures are invented.

type Entry = { name: string; kind: "file" | "dir" | "other"; mtimeMs: number };
type Tree = Record<string, Entry[]>;
type Note = { id: string; file: string; at: number; type: string; path: string };
type Snapshot = { groups: { label: string; notes: Note[] }[]; badge: number };

const HOME = "/home/n";
const STORE = "/data/agents/store/harbour-1a2b3c4d";
const REPO = "/repo";
const ROOT = `${REPO}/.agents/store`;
const MEMORY = `${HOME}/.claude/projects/-repo/memory`;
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
      if (hang && path.includes(hang)) return new Promise<string>(() => {}) as Promise<string>;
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
    loop: null,
    refused: null,
    refusedAt: 0,
    shelf: null,
    open: false,
    error: null,
    rev: null,
    list: firstTab(),
  });
  now = Date.UTC(2026, 11, 15, 12);
});
afterEach(settle);

/** A store of `count` notes across plans, reports, ideas and spikes, each with its own heading. */
function store800(count = 800) {
  const folders = ["plans", "reports", "ideas", "spikes"];
  const tree: Tree = { [ROOT]: folders.map(dir) };
  const texts: Record<string, string> = {};
  for (const folder of folders) tree[`${ROOT}/${folder}`] = [];
  for (let i = 0; i < count; i++) {
    const folder = folders[i % folders.length] as string;
    (tree[`${ROOT}/${folder}`] as Entry[]).push(file(`n${i}.md`, now - i * 60_000));
    texts[`${ROOT}/${folder}/n${i}.md`] = `# Title ${i}\n\nBody of note ${i}.\n`;
  }
  return { tree, texts };
}

test("Recent is the first tab, so the panel opens on it", () => {
  expect(firstTab()).toBe("recent");
  expect(TABS[0]?.id).toBe("recent");
});

test("an 800-note store is read once; its second load reads only the note that changed", async () => {
  const { tree, texts } = store800();
  const host = fake(tree, texts);
  const t = tab(host);
  t.controller.tick(spawn);
  await settle();
  t.controller.catalogue(spawn);
  await settle();
  expect(host.seen.reads).toHaveLength(800);
  expect(host.seen.most).toBeLessThanOrEqual(READS);
  const note = t
    .snapshot()
    .groups.flatMap((g) => g.notes)
    .find((n) => n.path === "ideas/n6.md")!;
  expect(t.notes.entry(note)).toMatchObject({ type: "idea", title: "Title 6" });
  // A list that needs more than the title takes the text from the catalogue: no read of its own.
  expect(t.controller.textOf(note)).toBe("# Title 6\n\nBody of note 6.\n");

  // One note written again: the next load lists it with its new time, and only it is read.
  const ideas = tree[`${ROOT}/ideas`] as Entry[];
  ideas[1] = file("n6.md", now + 1000);
  texts[`${ROOT}/ideas/n6.md`] = "# Title six, rewritten\n";
  now += EVERY + 1000;
  t.controller.tick(spawn);
  await settle();
  t.controller.catalogue(spawn);
  await settle();
  expect(host.seen.reads).toHaveLength(801);
  expect(host.seen.reads.at(-1)).toBe(`${ROOT}/ideas/n6.md`);
  const again = t
    .snapshot()
    .groups.flatMap((g) => g.notes)
    .find((n) => n.path === "ideas/n6.md")!;
  expect(t.notes.entry(again).title).toBe("Title six, rewritten");
});

test("rows are drawn by file name while a read that never answers is still pending", async () => {
  const tree: Tree = {
    [ROOT]: [dir("plans"), dir("reports")],
    [`${ROOT}/plans`]: [file("stuck.md", now - 1000), file("tide.md", now - 2000)],
    [`${ROOT}/reports`]: [file("gauges.md", now - 3000)],
  };
  const texts = {
    [`${ROOT}/plans/stuck.md`]: "# Never shown\n",
    [`${ROOT}/plans/tide.md`]: "# Tide plan\n",
    [`${ROOT}/reports/gauges.md`]: "# Gauge report\n",
  };
  const host = fake(tree, texts, { hang: "stuck.md" });
  const t = tab(host);
  t.controller.tick(spawn);
  await settle();
  // Drawn before any read: every row by its file name.
  const before = recentOf(t.snapshot(), t.notes.entry, { now });
  expect(before.flatMap((g) => g.rows.map((r) => r.entry.title))).toEqual([
    "stuck",
    "tide",
    "gauges",
  ]);
  // The fill never ends while one read hangs: it is not waited for, and the others answer.
  void t.notes.catalog.fill(t.snapshot().groups.flatMap((g) => g.notes));
  await flush();
  const rows = recentOf(t.snapshot(), t.notes.entry, { now }).flatMap((g) => g.rows);
  expect(rows.map((r) => r.entry.title)).toEqual(["stuck", "Tide plan", "Gauge report"]);
  expect(rows[0]?.entry).toMatchObject({ pending: true, type: "plan" });
});

test("the type filter finds a note of no other kind, and offers every type in a 368 px panel", async () => {
  const tree: Tree = {
    [ROOT]: [dir("reports"), dir("spikes"), file("loose.md", now - 5000)],
    [`${ROOT}/reports`]: [file("gauges.md", now - 3000)],
    [`${ROOT}/spikes`]: [file("probe.md", now - 4000)],
    [MEMORY]: [file("MEMORY.md", now - 6000)],
  };
  const host = fake(tree, {});
  const t = tab(host);
  t.controller.tick(spawn);
  await settle();
  const ids = (type: string | null) =>
    recentOf(t.snapshot(), t.notes.entry, { type, now }).flatMap((g) =>
      g.rows.map((r) => r.note.path),
    );
  expect(ids("note")).toEqual(["spikes/probe.md", "loose.md"]);
  expect(ids("memory")).toEqual(["MEMORY.md"]);
  expect(ids(null)).toHaveLength(4);
  // Reports lists by type, so the spike is in none of the other tabs' lists.
  expect(reportsOf(t.snapshot()).map((n: Note) => n.path)).toEqual(["reports/gauges.md"]);

  const types = FILTERS.map((f) => f.type);
  for (const type of ["plan", "report", "source", "idea", "finding", "fix", "note", "memory"])
    expect(types).toContain(type);
  // The chips are laid out for the panel's 280 px minimum, so they fit at 368 px too.
  expect(FILTER_WIDTH).toBeLessThanOrEqual(348);
  const lines = chipLines(FILTER_WIDTH);
  expect(lines.flat()).toHaveLength(FILTERS.length);
  for (const line of lines)
    expect(
      line.reduce((w, f) => w + chipWidth(f.label), 0) + (line.length - 1) * CHIP_GAP,
    ).toBeLessThanOrEqual(FILTER_WIDTH);
});

test("the dot on Recent appears for a new note and clears when Recent is opened", async () => {
  const tree: Tree = { [ROOT]: [file("old.md", now - 5000)] };
  const host = fake(tree, {});
  const t = tab(host);
  const recent = TABS.find((tab) => tab.id === "recent")!;
  t.controller.tick(spawn);
  await settle();
  expect(badgeOf(recent, { shown: null, notes: t.view.shared.at(-1) ?? null })).toBeNull();

  now += EVERY + 1000;
  tree[ROOT] = [...(tree[ROOT] as Entry[]), file("new.md", now)];
  t.controller.tick(spawn);
  await settle();
  expect(badgeOf(recent, { shown: null, notes: t.view.shared.at(-1) ?? null })).toBe("dot");

  // The panel open on another list: the dot stays.
  store.list = "reports";
  t.view.open = true;
  t.controller.tick(spawn);
  await settle();
  expect(badgeOf(recent, { shown: null, notes: t.view.shared.at(-1) ?? null })).toBe("dot");

  // Recent opened: cleared in the same look.
  store.list = "recent";
  t.controller.tick(spawn);
  expect(badgeOf(recent, { shown: null, notes: t.view.shared.at(-1) ?? null })).toBeNull();
  await settle();
});

test("a store Herdr refuses to watch is asked again on a timer", async () => {
  const tree: Tree = { [ROOT]: [file("a.md", now - 5000)] };
  const host = fake(tree, {});
  const t = tab(host);
  t.controller.tick(spawn);
  await settle();
  expect(store.shelf).toBeTruthy();

  // Watched: listed once more as the watch starts (a note written before it began would be
  // missed), then no load before the 30-second look.
  let watches = 0;
  const watching = () => {
    watches += 1;
    return new Promise<string[]>(() => {});
  };
  t.controller.watch(spawn, watching);
  pending.length = 0;
  expect(store.at).toBe(0);
  t.controller.tick(spawn);
  await settle();
  const loadedAt = store.at;
  expect(loadedAt).toBe(now);
  now += POLL + 1000;
  t.controller.tick(spawn);
  await settle();
  expect(store.at).toBe(loadedAt);

  // Refused: not asked to watch again, and read every POLL instead.
  store.watched = null;
  const refusing = () => {
    watches += 1;
    return Promise.reject(new Error("too many folders to watch"));
  };
  t.controller.watch(spawn, refusing);
  await settle();
  expect(store.refused).toBe(store.shelf);
  t.controller.watch(spawn, refusing);
  await settle();
  expect(watches).toBe(2);
  now += POLL + 1000;
  t.controller.tick(spawn);
  await settle();
  expect(store.at).toBe(now);
});

test("a store Herdr refused to watch is asked again later, and watched once it accepts", async () => {
  const tree: Tree = { [ROOT]: [file("a.md", now - 5000)] };
  const t = tab(fake(tree, {}));
  t.controller.tick(spawn);
  await settle();
  let asks = 0;
  let accepting = false;
  const watchFolder = () => {
    asks += 1;
    return accepting ? new Promise<string[]>(() => {}) : Promise.reject(new Error("too many"));
  };
  t.controller.watch(spawn, watchFolder);
  await settle();
  expect(store.refused).toBe(store.shelf);
  expect(store.watched).toBeNull();

  // Soon after: not asked again. Later, and Herdr accepts: watched, no longer polled.
  now += WATCH_AGAIN - 1000;
  t.controller.watch(spawn, watchFolder);
  await settle();
  expect(asks).toBe(1);
  accepting = true;
  now += 2000;
  t.controller.watch(spawn, watchFolder);
  // The watch it accepted never ends: it is not waited for.
  pending.length = 0;
  await flush();
  expect(asks).toBe(2);
  expect(store.refused).toBeNull();
  expect(store.watched).toBe(store.shelf);
  t.controller.tick(spawn);
  await settle();
  const loadedAt = store.at;
  now += POLL + 1000;
  t.controller.tick(spawn);
  await settle();
  expect(store.at).toBe(loadedAt);
});

test("the dot stays while a search's answer, not Recent, is the list on screen", () => {
  const panel = { tab: "recent" };
  const answers = (id: string) => id === "files";
  expect(listShown(panel, "idle", answers)).toBe("recent");
  expect(listShown(panel, "found", answers)).toBe("files");
  expect(listShown({ tab: "files" }, "found", answers)).toBe("files");
});

test("reads that never answer free their slots after a while, and the other titles arrive", async () => {
  const files = Array.from({ length: READS }, (_, i) => file(`stuck${i}.md`, now - 1000 - i));
  const tree: Tree = {
    [ROOT]: [dir("plans")],
    [`${ROOT}/plans`]: [...files, file("tide.md", now - 9000), file("gauges.md", now - 9500)],
  };
  const texts = {
    [`${ROOT}/plans/tide.md`]: "# Tide plan\n",
    [`${ROOT}/plans/gauges.md`]: "# Gauges\n",
  };
  const t = tab(fake(tree, texts, { hang: "stuck" }));
  t.controller.tick(spawn);
  await settle();
  const notes = t.snapshot().groups.flatMap((g) => g.notes);
  void t.notes.catalog.fill(notes);
  await flush();
  const title = (name: string) =>
    t.notes.entry(notes.find((n) => n.path === `plans/${name}.md`)!).title;
  // Every slot is held: the rows are drawn by name, and nothing else has been read.
  expect(title("tide")).toBe("tide");
  now += READ_TIMEOUT + 1;
  void t.notes.catalog.fill(notes);
  await flush();
  expect(title("tide")).toBe("Tide plan");
  expect(title("gauges")).toBe("Gauges");
});

test("a read that ran out of time still counts when it answers late", async () => {
  let at = 1000;
  let answer: (text: string) => void = () => {};
  const catalog = createCatalog({
    read: () => new Promise<string>((resolve) => (answer = resolve)),
    concurrency: 1,
    clock: () => at,
  });
  const note = { id: "n:a.md", file: "/s/a.md", at: 1, path: "a.md", type: "note" };
  void catalog.fill([note]);
  await flush();
  at += READ_TIMEOUT + 1;
  void catalog.fill([note]);
  answer("# Late title\n");
  await flush();
  expect(catalog.entry(note).title).toBe("Late title");
});

test("a read for an older state of a note ends without touching what the newer one found", async () => {
  let at = 1000;
  const answers: ((text: string) => void)[] = [];
  const catalog = createCatalog({
    read: () => new Promise<string>((resolve) => answers.push(resolve)),
    clock: () => at,
  });
  const note = { id: "n:a.md", file: "/s/a.md", at: 1, path: "a.md", type: "note" };
  const written = { ...note, at: 2 };
  void catalog.fill([note]);
  void catalog.fill([written]);
  await flush();
  answers[1]?.("# Written again\n");
  await flush();
  expect(catalog.entry(written).title).toBe("Written again");
  at += READ_TIMEOUT + 1;
  void catalog.fill([written]);
  await flush();
  expect(catalog.entry(written).title).toBe("Written again");
});

test("a read that failed is tried again after a while, not at every look", async () => {
  let at = 1_000_000;
  let reads = 0;
  const catalog = createCatalog({
    read: async () => {
      reads += 1;
      if (reads === 1) throw new Error("busy");
      return "# Back again\n";
    },
    clock: () => at,
  });
  const note = { id: "n:a.md", file: "/s/a.md", at: 1, path: "a.md", type: "note" };
  await catalog.fill([note]);
  expect(catalog.entry(note).title).toBe("a");
  at += RETRY - 1000;
  await catalog.fill([note]);
  expect(reads).toBe(1);
  at += 2000;
  await catalog.fill([note]);
  expect(reads).toBe(2);
  expect(catalog.entry(note).title).toBe("Back again");
});

test("a note's one entry stays one however many times it is written", async () => {
  let at = 1;
  const catalog = createCatalog({ read: async () => `# Version ${at}\n` });
  for (let i = 0; i < 5; i++) {
    at += 1;
    const note = { id: "n:a.md", file: "/s/a.md", at, path: "a.md", type: "note" };
    await catalog.fill([note]);
    expect(catalog.entry(note).title).toBe(`Version ${at}`);
  }
  expect(catalog.size()).toBe(1);
});

test("a note is put under its period in the local time of a fixed zone", () => {
  const was = process.env.TZ;
  process.env.TZ = "Europe/Copenhagen";
  try {
    const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
    const now = at(2026, 12, 15);
    expect(periodOf(at(2026, 12, 15, 1), now)).toBe("Since yesterday");
    expect(periodOf(at(2026, 12, 14, 0), now)).toBe("Since yesterday");
    expect(periodOf(at(2026, 12, 13, 23), now)).toBe("Earlier in December");
    // A note from the future is as new as it gets.
    expect(periodOf(at(2027, 3, 1), now)).toBe("Since yesterday");
    // The month boundary: the first of the month at midnight, seen from the 1st.
    const first = at(2026, 12, 1, 0);
    expect(periodOf(at(2026, 11, 30, 23), first)).toBe("Since yesterday");
    expect(periodOf(at(2026, 11, 29, 23), first)).toBe("November");
    // The year changes: January seen from the year after.
    expect(periodOf(at(2026, 12, 20), at(2027, 1, 15))).toBe("December 2026");
    expect(periodOf(at(2027, 1, 2), at(2027, 1, 15))).toBe("Earlier in January");
    expect(periodOf(at(2026, 12, 31, 23), at(2027, 1, 1, 9))).toBe("Since yesterday");
    expect(periodOf(at(2026, 12, 30, 23), at(2027, 1, 1, 9))).toBe("December 2026");
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});

test("a draw leaves a list's slow first pass to the queue, and keeps what it drew meanwhile", () => {
  let now = 0;
  const catalog = createCatalog({ read: async () => "", clock: () => now });
  let runs = 0;
  // A pass that takes 30 ms by the catalogue's clock.
  const slow = (value: string) => () => ((runs += 1), (now += 30), value);
  catalog.budget(4);
  expect(catalog.memo("list", ["store"], slow("first"))).toBeUndefined();
  expect(runs).toBe(0);
  catalog.budget();
  expect(catalog.owed()).toBe(true);
  while (catalog.work(40));
  expect(runs).toBe(1);
  // Something else moved: the draw has the kept groups, and the queue works out the next.
  catalog.budget(4);
  expect(catalog.memo("list", ["store", 2], slow("second"))).toBe("first");
  expect(runs).toBe(1);
  catalog.budget();
  while (catalog.work(40));
  expect(catalog.memo("list", ["store", 2], slow("third"))).toBe("second");
  // Outside a draw (a key) it is worked out at once.
  expect(catalog.memo("list", ["other"], slow("fourth"))).toBe("fourth");
});

test("a draw works out a quick pass itself when nothing is kept for what it shows", () => {
  let now = 0;
  const catalog = createCatalog({ read: async () => "", clock: () => now });
  catalog.memo("list", ["store"], () => "first");
  catalog.budget(4);
  expect(catalog.memo("list", ["filtered"], () => "second")).toBe("second");
  expect(catalog.owed()).toBe(false);
  // Quick for the store it had, but the next may be the whole store: the queue's.
  expect(catalog.memo("list", ["filtered", 2], () => "third")).toBe("second");
  expect(catalog.owed()).toBe(true);
});

// A row says what it holds: a plan its stage, a file of findings how many and how many are undecided.
const rowsOfPaths = (paths: string[], o: Record<string, unknown> = {}) => {
  const notes = paths.map((path, i) => ({
    id: `n${i}`,
    name: path.split("/").slice(1).join("/") || path,
    file: `/s/${path}`,
    path,
    at: Date.UTC(2026, 11, 15, 12) - i * 1000,
    kind: "markdown",
    type: path.startsWith("plans/")
      ? "plan"
      : path.startsWith("findings/")
        ? "finding"
        : path.startsWith("ideas/")
          ? "idea"
          : "note",
  }));
  const entryOf = (n: { path: string; type: string }) => ({
    type: n.type,
    title: n.path.includes("HANDOFF")
      ? "Quay works, stage two: handoff"
      : (n.path.split("/").pop() ?? ""),
    pending: false,
  });
  const labels = [...new Set(notes.map((n) => n.path.split("/")[0] as string))];
  const groups = labels.map((label) => ({
    label,
    notes: notes.filter((n) => n.path.startsWith(`${label}/`)),
    artefacts: 0,
  }));
  return recentOf({ groups }, entryOf as never, {
    now: Date.UTC(2026, 11, 15, 13),
    ...o,
  }).flatMap((g: any) => g.rows) as any[];
};

test("a plan's row says its stage and is titled by its handoff", () => {
  const paths = ["plans/quay/HANDOFF.md", "plans/quay/PROGRESS.md"];
  const stage = (group: string, extra = {}) =>
    rowsOfPaths(paths, {
      plans: new Map([
        ["plans/quay", { group, done: 14, total: 19, title: "Quay works, stage two", ...extra }],
      ]),
    })[0];
  expect(stage("done").detail).toBe("Plan, done");
  expect(stage("requirements").detail).toBe("Plan, requirements only");
  expect(stage("unfinished").detail).toBe("Plan, 14 of 19");
  expect(stage("waiting").detail).toBe("Plan, waiting on you");
  expect(stage("done").entry.title).toBe("Quay works, stage two");
  // Before the plans are worked out the row says what it knows, and the title leaves "handoff" off.
  const before = rowsOfPaths(paths)[0];
  expect(before.detail).toBe("Plan, 2 notes");
  expect(before.entry.title).toBe("Quay works, stage two");
});

test("a file of findings says how many it holds and how many are undecided", () => {
  const items = (statuses: (string | null)[]) =>
    statuses.map((status, i) => ({ number: i + 1, status }));
  const row = (type: string, statuses: (string | null)[] | undefined) =>
    rowsOfPaths([`${type === "idea" ? "ideas" : "findings"}/harbour.md`], {
      itemsOf: statuses ? () => items(statuses) : undefined,
    })[0];
  expect(row("finding", [null, null, "picked: yes", null]).detail).toBe("4 findings, 3 undecided");
  expect(row("idea", ["rejected", null]).detail).toBe("2 ideas, 1 undecided");
  expect(row("finding", ["done"]).detail).toBe("1 finding, all decided");
  // Not read yet, or without numbered items: the type, as before.
  expect(row("finding", undefined).detail).toBe("Finding");
  expect(row("finding", []).detail).toBe("Finding");
});

test("a file of findings or ideas is named without its label", () => {
  const row = (path: string) => rowsOfPaths([path])[0];
  expect(row("findings/harbour.md").entry.title).toBe("harbour.md");
  const labelled = recentOf(
    {
      groups: [
        {
          label: "findings",
          artefacts: 0,
          notes: [
            {
              id: "a",
              name: "a.md",
              file: "/s/a",
              path: "findings/a.md",
              at: 1,
              kind: "markdown",
              type: "finding",
            },
          ],
        },
      ],
    },
    (() => ({ type: "finding", title: "Findings: harbour (round 2)", pending: false })) as never,
    { now: 100 },
  ).flatMap((g: any) => g.rows);
  expect(labelled[0].entry.title).toBe("harbour (round 2)");
});

test("the type filter fits on one line at the default panel width", () => {
  // The types a store has, short of the harness's own memory and artifact groups.
  const all = FILTERS.filter((f) => f.type !== "memory" && f.type !== "artifact").map((f) => ({
    ...f,
  }));
  const [line, ...more] = chipLines(348, all);
  expect(more).toEqual([]);
  expect(line).toHaveLength(all.length);
  // At the narrowest panel it wraps instead of clipping.
  expect(chipLines(FILTER_WIDTH, all).length).toBeGreaterThan(1);
});

test("the tab bar fits its six tabs with Recent's dot and a number on Plans and on Fixes at 368 px", () => {
  const badges: Record<string, null | "dot" | number> = { recent: "dot", plans: 12, fixes: 24 };
  const tabs = TABS.filter((tab) => tab.shown);
  const used =
    tabs.reduce((sum, tab) => sum + tabWidth(tab.label, badges[tab.id] ?? null), 0) +
    (tabs.length - 1) * TAB_GAP +
    2 * TAB_PAD;
  expect(tabs.map((tab) => tab.id)).toContain("files");
  expect(used).toBeLessThanOrEqual(368 - 2 * TAB_INSET);
});

test("going back and forth between stores keeps one watch loop, and a left store's watch is let go", async () => {
  const t = tab(fake({ [ROOT]: [file("a.md", now - 5000)] }, {}));
  const calls: { dir: string; cancelled: boolean; fired: boolean; fire: () => void }[] = [];
  const watchFolder = (dir: string) => {
    let resolve = () => {};
    const fire = () => {
      entry.fired = true;
      resolve();
    };
    const call = Object.assign(new Promise<string[]>((done) => (resolve = () => done([]))), {
      cancel: () => (entry.cancelled = true),
    });
    const entry = { dir, cancelled: false, fired: false, fire };
    calls.push(entry);
    return call;
  };
  let changes = 0;
  const changed = () => void (changes += 1);
  const follow = async (dir: string) => {
    store.shelf = dir;
    t.controller.watch(spawn, watchFolder, changed);
    // A loop waits for its change for good: it is not something to settle.
    pending.length = 0;
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  for (const dir of ["/a", "/b", "/a", "/b", "/a"]) await follow(dir);
  expect(calls.filter((call) => !call.cancelled && !call.fired).map((call) => call.dir)).toEqual([
    "/a",
  ]);
  changes = 0;
  calls.at(-1)?.fire();
  await new Promise((resolve) => setTimeout(resolve, 0));
  // One change in /a: one look, and one watch armed in its place.
  expect(changes).toBe(1);
  expect(calls.filter((call) => !call.cancelled && !call.fired)).toHaveLength(1);
  // No store: nothing is watched.
  await follow("");
  expect(calls.filter((call) => !call.cancelled && !call.fired)).toHaveLength(0);
});

test("a store Herdr won't watch ends the watch of the store before it", async () => {
  const t = tab(fake({ [ROOT]: [file("a.md", now - 5000)] }, {}));
  const live = new Set<string>();
  const watchFolder = (dir: string) => {
    if (dir === "/b") return Promise.reject(new Error("refused"));
    live.add(dir);
    return Object.assign(new Promise<string[]>(() => {}), { cancel: () => live.delete(dir) });
  };
  // B is refused, then A is watched, then B again before its refusal has run out.
  for (const dir of ["/b", "/a", "/b"]) {
    store.shelf = dir;
    t.controller.watch(spawn, watchFolder);
    pending.length = 0;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect([...live]).toEqual([]);
});

test("a feed that closes lets the next feed watch the same store again", async () => {
  const t = tab(fake({ [ROOT]: [file("a.md", now - 5000)] }, {}));
  let asked = 0;
  const watchFolder = () => {
    asked += 1;
    return new Promise<string[]>(() => {});
  };
  store.shelf = "/a";
  store.feeding = true;
  t.controller.watch(spawn, watchFolder);
  pending.length = 0;
  t.controller.closeFeed();
  expect(store.feeding).toBe(false);
  t.controller.watch(spawn, watchFolder);
  pending.length = 0;
  expect(asked).toBe(2);
});

test("the sources of every report are found in one pass over the notes, not one scan a report", () => {
  let looks = 0;
  const note = (path: string, type: string) => ({
    id: `g:${path}`,
    name: path.split("/").slice(1).join("/"),
    path,
    file: `/s/${path}`,
    at: Date.now(),
    get type() {
      looks++;
      return type;
    },
  });
  const reports = [];
  const sources = [];
  for (let i = 0; i < 100; i++) {
    reports.push(note(`reports/topic-${i}.md`, "report"));
    for (let k = 0; k < 3; k++) sources.push(note(`research_notes/topic-${i}/s${k}.md`, "source"));
  }
  const groups = [
    { label: "reports", notes: reports },
    { label: "research_notes", notes: sources },
  ];
  const rows = recentOf({ groups } as never, (() => ({})) as never, {
    now: Date.now() + 1000,
  }).flatMap((g) => g.rows);
  expect(rows.filter((r) => r.kind === "report")).toHaveLength(100);
  expect(rows.find((r) => r.kind === "report")?.notes).toHaveLength(4);
  // 400 notes: a scan for each of the 100 reports would read `type` 40,000 times.
  expect(looks).toBeLessThan(400 * 12);
});
