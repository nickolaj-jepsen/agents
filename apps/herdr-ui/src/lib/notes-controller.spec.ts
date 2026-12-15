import { afterEach, beforeEach, expect, test } from "vitest";
import { EVERY, createController, createPanel, store } from "../mods/notes/controller.js";
import { createNotes } from "../mods/notes/work.js";

// The tab's behaviour, as `main.js` runs it: the view holds nothing but the drawing, so what it
// does — a count cleared in the same look that cleared it, a link asked about again when the tab
// reopens, a search or a note dropped when the store moves — is held here. The steps over the
// notes plugin's lib are the real ones (`work.js`), over a fake host; the tasks run as they are
// spawned, and `share` is where the tab strip would be told.

type Note = { id: string; name: string; file: string; kind: "markdown" | "html"; at: number };
type Group = { label: string; notes: Note[]; artefacts: number; isMemory?: boolean };
type Snapshot = {
  key: string;
  repo?: string;
  cwd: string | null;
  place: "store" | "outside" | "none";
  notice?: string;
  unsupported?: string;
  groups: Group[];
  shelf?: string;
  memory?: string;
  badge: number;
  newest?: Note;
  rev: string;
};
type Follow = { cwd: string | null; machine: string | null; space?: string | null };
type Hit = { note: Note; path: string; where: "name" | "content"; snippet?: string };
/** The panel's state as the view reads it: the shapes `main.js` draws from the controller's work. */
type Panel = {
  query: string;
  hits: {
    hits: Hit[];
    scanned: number;
    held: boolean;
    query: string;
    key: string;
    rev: string;
  } | null;
  reader: { note: Note; body?: { text: string } | { problem: string } } | null;
  said: { text: string; warn: boolean } | null;
  tab: string;
  tabs: { files: { opened: string[]; cursor: string | null } } & Record<string, unknown>;
  repo?: string;
};
const panelState = () => createPanel() as unknown as Panel;
type Entry = { name: string; kind: "file" | "dir" | "other"; mtimeMs: number };
type Tree = Record<string, Entry[]>;

const HOME = "/home/n";
const STORES = "/data/agents/store";
const STORE = `${STORES}/shop-1a2b3c4d`;
const REPO = "/repo";
const MEMORY = `${HOME}/.claude/projects/-repo/memory`;

const file = (name: string, mtimeMs: number): Entry => ({ name, kind: "file", mtimeMs });
const dir = (name: string): Entry => ({ name, kind: "dir", mtimeMs: 0 });

const link = (cwd = REPO) =>
  [`root\t${cwd}`, `main\t${REPO}`, "id\tshop-1a2b3c4d", `store\t${STORE}`, "state\tok"].join("\n");

/** The link script's answer for a checkout of a repository of its own, its store named by `id`. */
const linkFor = (cwd: string, { id = "shop-1a2b3c4d", main = REPO, state = "ok" } = {}) =>
  [
    `root\t${cwd}`,
    `main\t${main}`,
    `id\t${id}`,
    `store\t/data/agents/store/${id}`,
    `state\t${state}`,
  ].join("\n");

/** What `stat` answers in these fakes: a file `files` holds, or a folder (the checkout's link among them). */
type Stat = { kind: "file" | "dir" | "other"; size: number; realPath?: string };

/**
 * A host over `tree` and `files`, the link script answering for `REPO`; a checkout's link leads to
 * `real`'s answer for it, else to itself.
 */
function fake({
  tree = {} as Tree,
  files = {} as Record<string, string>,
  real = {} as Record<string, string>,
} = {}) {
  const calls: string[][] = [];
  return {
    calls,
    run: async (argv: string[]) => {
      calls.push(argv);
      return argv[0] === "sh" && argv[1] === "-c"
        ? { exitCode: 0, stdout: `${link()}\n` }
        : { exitCode: 0, stdout: "" };
    },
    list: async (folder: string) => tree[folder] ?? [],
    stat: async (path: string): Promise<Stat | undefined> =>
      path in files
        ? { kind: "file", size: (files[path] as string).length, realPath: path }
        : path in tree || path in real || path.endsWith("/.agents/store")
          ? { kind: "dir", size: 0, realPath: real[path] ?? path }
          : undefined,
    read: async (path: string) => {
      if (!(path in files)) throw new Error("no such file");
      return files[path] as string;
    },
    env: async (name: string) => (name === "HOME" ? HOME : undefined),
    platform: async () => "linux" as const,
  };
}

/** A clock the test moves, and the time the tab is looked at. */
let now = 1_000_000;
const clock = () => now;

/**
 * A tab: the real steps over `host`, and a controller whose followed folder and shown panel the
 * test sets. What a step spawns runs before the test settles, so it reads the state after the work,
 * as a person looking at the screen would.
 */
function tab({
  host = fake(),
  open = false,
  follow = { cwd: REPO, machine: null } as Follow,
} = {}) {
  const shared: { key: string; badge: number; newest: string | null; rev: string }[] = [];
  const view = {
    follow,
    open,
    shared,
    notes: createNotes({
      host,
      home: HOME,
      env: async () => ({ HOME, XDG_DATA_HOME: "/data" }),
      clock,
    }),
    panel: panelState(),
  };
  const spawn = (work: () => Promise<void>) => {
    pending.push(work());
  };
  const controller = createController({
    notes: () => view.notes,
    followed: () => view.follow,
    openTab: () => view.open,
    share: (key: string, value: (typeof shared)[number]) => shared.push(value),
    clock,
  });
  return { view, controller, spawn };
}

/** What every tab here spawned: run to the end, then let go. */
const pending: Promise<void>[] = [];

/** Runs what the steps spawned, including what those tasks spawn. */
const settle = async () => {
  for (let pass = 0; pass < 20; pass++) {
    const running = pending.splice(0, pending.length);
    if (!running.length) return;
    await Promise.all(running);
  }
};

beforeEach(() => {
  // The module-level store is shared by every copy of the mod, as in the app: a test starts from a
  // restart, where nothing has been read and the header knows no count.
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
  now = 1_000_000;
});

/** Lets everything that is not waiting on a held read run: microtasks, and turns of the loop. */
const flush = async () => {
  for (let turn = 0; turn < 500; turn++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let turn = 0; turn < 500; turn++) await Promise.resolve();
};

afterEach(settle);

/** One look at the tab, from `follow`, with everything it spawns run. */
const look = async (t: ReturnType<typeof tab>, follow?: Follow) => {
  if (follow) t.view.follow = follow;
  t.controller.tick(t.spawn);
  await settle();
};

const snapshot = (t: ReturnType<typeof tab>) => t.view.notes.snapshot() as Snapshot;
const groups = (t: ReturnType<typeof tab>) => snapshot(t).groups;

const storeTree = (): Tree => ({
  [`${REPO}/.agents/store`]: [dir("plans"), file("loose.md", 900)],
  [`${REPO}/.agents/store/plans`]: [file("retry-after.md", 950)],
  [MEMORY]: [file("MEMORY.md", 800)],
});

test("the count is cleared and published in the same look that clears it", async () => {
  const tree = storeTree();
  const t = tab({ host: fake({ tree }) });
  await look(t);
  expect(snapshot(t).badge).toBe(0);

  // A note written while the tab is closed: the next look, a watch wake's or the 30-second one's,
  // reads it, and the header is told about it.
  now += EVERY + 10_000;
  tree[`${REPO}/.agents/store`] = [
    ...(tree[`${REPO}/.agents/store`] as Entry[]),
    file("new.md", now),
  ];
  t.controller.tick(t.spawn);
  await settle();
  expect(t.view.shared.at(-1)?.badge).toBe(1);

  // Opened: the tab's own count goes at once, in that look, without waiting for a load.
  t.view.open = true;
  t.controller.tick(t.spawn);
  const told = t.view.shared.at(-1);
  expect(told?.badge).toBe(0);
  await settle();
});

test("a folder that cannot be read has no count, and the last folder's count is published away", async () => {
  const t = tab({ host: fake({ tree: storeTree() }) });
  await look(t);
  now += 10_000;
  t.view.follow = { cwd: "/srv/api", machine: "vps" };
  t.controller.tick(t.spawn);
  // Before any load answers: the header is told the new folder and no count, not the old one.
  expect(t.view.shared.at(-1)).toMatchObject({ key: "vps:/srv/api", badge: 0 });
  await settle();
  expect(t.view.shared.at(-1)).toMatchObject({ key: "vps:/srv/api", badge: 0, newest: null });
});

test("a tab that reopens asks about the store again, so one another session was making appears", async () => {
  const tree = storeTree();
  const host = fake({ tree });
  const baseRun = host.run;
  let asks = 0;
  // The first answer is what a store another session holds says; after that it is simply there.
  host.run = async (argv: string[]) => {
    if (argv[2]?.includes("agents-store-id")) {
      asks += 1;
      return {
        exitCode: 0,
        stdout: asks === 1 ? "state\tbusy\n" : `${link()}\n`,
      };
    }
    return baseRun(argv);
  };
  const t = tab({ host });
  await look(t);
  expect(asks).toBe(1);
  expect(snapshot(t).place).toBe("none");
  expect(snapshot(t).notice).toBe(
    "Another session is setting up this repository's store. Open Notes again in a moment.",
  );

  // Opened: the link is asked about at once, whatever the wait it was told to leave it for.
  t.view.open = true;
  t.controller.tick(t.spawn);
  await settle();
  expect(asks).toBe(2);
  expect(snapshot(t).place).toBe("store");
  expect(groups(t).length).toBeGreaterThan(0);
  expect(snapshot(t).notice).toBeUndefined();

  // Still open: a look does not keep asking.
  now += 2_000;
  t.controller.tick(t.spawn);
  await settle();
  expect(asks).toBe(2);
});

test("a search is dropped, and asked again, when the store moves under it", async () => {
  const tree = storeTree();
  const t = tab({ host: fake({ tree }) });
  await look(t);
  const first = (snapshot(t) as Snapshot).rev;

  t.view.panel.query = "backoff";
  t.controller.find(t.spawn, t.view.panel);
  await settle();
  expect(t.view.panel.hits?.rev).toBe(first);
  const found = t.view.panel.hits?.hits.length;

  // The store moves: what was found is not drawn, and the tab asks again for the same words.
  now += EVERY + 10_000;
  tree[`${REPO}/.agents/store`] = [
    ...(tree[`${REPO}/.agents/store`] as Entry[]),
    file("backoff.md", now),
  ];
  t.controller.tick(t.spawn);
  await settle();
  // The list moved. What was drawn is tagged with the revision it was found in, so it is not drawn
  // as this list's answer; the panel's own look drops it and asks again for the same words.
  expect(t.view.panel.hits?.rev).toBe(first);
  expect(snapshot(t).rev).not.toBe(first);
  t.controller.revalidate(t.spawn, t.view.panel);
  expect(t.view.panel.hits).toBeNull();
  await settle();
  expect(t.view.panel.hits?.rev).toBe(snapshot(t).rev);
  // The note written in the meantime answers to the words, by its name.
  expect(t.view.panel.hits?.hits.length).toBe((found ?? 0) + 1);
  expect(t.view.panel.hits?.hits.at(-1)?.path).toBe("backoff.md");
});

test("a search answered for another folder is never drawn", async () => {
  const t = tab({ host: fake({ tree: storeTree() }) });
  await look(t);
  t.view.panel.query = "retry";
  // The tab moves before the answer arrives: the ask is for the folder it was made in.
  t.controller.find(t.spawn, t.view.panel);
  t.view.follow = { cwd: REPO, machine: "vps" };
  await settle();
  expect(t.view.panel.hits).toBeNull();
  // And the panel's own look drops it, whatever it holds.
  t.view.panel.hits = {
    hits: [],
    scanned: 0,
    held: false,
    query: "retry",
    key: REPO,
    rev: "stale",
  };
  t.controller.revalidate(t.spawn, t.view.panel);
  expect(t.view.panel.hits).toBeNull();
});

test("the note being read is read again when it is written, and closed when it is deleted", async () => {
  const tree = storeTree();
  const path = `${REPO}/.agents/store/plans/retry-after.md`;
  const files: Record<string, string> = { [path]: "# Retry\n" };
  const t = tab({ host: fake({ tree, files }) });
  await look(t);
  const note = snapshot(t).groups[0]?.notes[0] as Note;
  expect(note.name).toBe("retry-after.md");

  t.controller.read(t.spawn, t.view.panel, note);
  await settle();
  expect(t.view.panel.reader?.body).toEqual({ text: "# Retry\n" });

  // Written again by an agent: the reader has the new words, without being opened again.
  now += EVERY + 10_000;
  tree[`${REPO}/.agents/store/plans`] = [file("retry-after.md", now)];
  files[path] = "# Retry\n\nNow with backoff.\n";
  t.controller.tick(t.spawn);
  await settle();
  t.controller.revalidate(t.spawn, t.view.panel);
  await settle();
  expect(t.view.panel.reader?.body).toEqual({ text: "# Retry\n\nNow with backoff.\n" });

  // Deleted: the reader closes rather than showing what is no longer there.
  now += EVERY + 10_000;
  tree[`${REPO}/.agents/store/plans`] = [];
  t.controller.tick(t.spawn);
  await settle();
  t.controller.revalidate(t.spawn, t.view.panel);
  expect(t.view.panel.reader).toBeNull();
});

test("a note of the same path in another repository is not what this repository's note reads as", async () => {
  const other = "/other";
  const planA = `${REPO}/.agents/store/plans/x.md`;
  const planB = `${other}/.agents/store/plans/x.md`;
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans")],
    [`${REPO}/.agents/store/plans`]: [file("x.md", 900)],
    [`${other}/.agents/store`]: [dir("plans")],
    [`${other}/.agents/store/plans`]: [file("x.md", 500)],
  };
  const files: Record<string, string> = { [planA]: "# A's plan\n", [planB]: "# B's plan\n" };
  const host = fake({ tree, files });
  const baseRun = host.run;
  host.run = async (argv: string[]) => {
    const cwd = argv[4];
    if (cwd === other)
      return { exitCode: 0, stdout: `${linkFor(other, { id: "other-9f8e7d6c", main: other })}\n` };
    return baseRun(argv);
  };
  const t = tab({ host });
  await look(t);
  expect(snapshot(t).repo).toBe("id:shop-1a2b3c4d");
  const a = groups(t)[0]?.notes[0] as Note;
  expect(a.id).toBe("plans:plans/x.md");

  t.controller.read(t.spawn, t.view.panel, a);
  await settle();
  expect(t.view.panel.reader?.body).toEqual({ text: "# A's plan\n" });
  expect(t.controller.readerIn(t.view.panel)?.shown.repo).toBe("id:shop-1a2b3c4d");

  // The other repository has a note of the same id. Nothing of A's is drawn as B's: the reader
  // belongs to the repository it was opened in.
  await look(t, { cwd: other, machine: null });
  expect(snapshot(t).repo).toBe("id:other-9f8e7d6c");
  expect(t.controller.readerIn(t.view.panel)).toBeNull();
  // And the panel's own look closes it rather than reading B's note into it.
  t.controller.revalidate(t.spawn, t.view.panel);
  expect(t.view.panel.reader).toBeNull();
  await settle();
});

test("another worktree of the same repository keeps the note open, and reads it again if written", async () => {
  const worktree = `${REPO}-feature`;
  const plan = `${STORE}/plans/x.md`;
  const tree: Tree = {
    [STORE]: [dir("plans")],
    [`${STORE}/plans`]: [file("x.md", 900)],
  };
  const files: Record<string, string> = { [plan]: "# Plan\n" };
  const real: Record<string, string> = {
    [`${REPO}/.agents/store`]: STORE,
    [`${worktree}/.agents/store`]: STORE,
  };
  const host = fake({ tree, files, real });
  const baseRun = host.run;
  host.run = async (argv: string[]) => {
    const cwd = argv[4];
    if (cwd === REPO || cwd === worktree)
      return { exitCode: 0, stdout: `${linkFor(cwd, { main: REPO })}\n` };
    return baseRun(argv);
  };

  const t = tab({ host });
  await look(t);
  const note = groups(t)[0]?.notes[0] as Note;
  t.controller.read(t.spawn, t.view.panel, note);
  await settle();
  expect(t.view.panel.reader?.body).toEqual({ text: "# Plan\n" });

  // Another worktree of the same repository lists the same store: the note stays open.
  await look(t, { cwd: worktree, machine: null });
  expect(snapshot(t).repo).toBe("id:shop-1a2b3c4d");
  expect(t.controller.readerIn(t.view.panel)?.note.id).toBe("plans:plans/x.md");

  // Written since: read again, in place.
  now += EVERY + 10_000;
  tree[`${STORE}/plans`] = [file("x.md", now)];
  files[plan] = "# Plan\n\nNow with backoff.\n";
  t.controller.tick(t.spawn);
  await settle();
  t.controller.revalidate(t.spawn, t.view.panel);
  await settle();
  expect(t.view.panel.reader?.body).toEqual({ text: "# Plan\n\nNow with backoff.\n" });
});

test("a read that answers late for an older state of the note does not overwrite the newer words", async () => {
  const plan = `${REPO}/.agents/store/plans/x.md`;
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans")],
    [`${REPO}/.agents/store/plans`]: [file("x.md", 900)],
  };
  const host = fake({ tree });
  const waiting: ((text: string) => void)[] = [];
  // Every read of this note waits, so two of them can be answered out of order.
  host.read = async (path: string) =>
    new Promise<string>((resolve) => {
      if (path !== plan) throw new Error("no such file");
      waiting.push(resolve);
    });
  const baseStat = host.stat;
  host.stat = async (path: string) => (path === plan ? { kind: "file", size: 10 } : baseStat(path));

  const t = tab({ host });
  await look(t);
  const first = groups(t)[0]?.notes[0] as Note;
  t.controller.read(t.spawn, t.view.panel, first);
  await flush();
  expect(waiting).toHaveLength(1);

  // Written again while the first read is still out, and read again: the newer state of the note.
  now += EVERY + 10_000;
  tree[`${REPO}/.agents/store/plans`] = [file("x.md", now)];
  t.controller.tick(t.spawn);
  await flush();
  t.controller.revalidate(t.spawn, t.view.panel);
  await flush();
  const second = groups(t)[0]?.notes[0] as Note;
  expect(second.at).toBe(now);
  expect(waiting).toHaveLength(2);

  // The newer read answers first...
  waiting[1]?.("# Plan, the newer words\n");
  await flush();
  expect(t.view.panel.reader?.body).toEqual({ text: "# Plan, the newer words\n" });
  // ...and the older one, arriving late, has nowhere to land.
  waiting[0]?.("# Plan, the older words\n");
  await flush();
  expect(t.view.panel.reader?.body).toEqual({ text: "# Plan, the newer words\n" });
  expect(t.view.panel.reader?.note.at).toBe(now);
});

test("folders open and close, and the keyboard walks the tree as it is drawn", async () => {
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans"), dir("reports")],
    [`${REPO}/.agents/store/plans`]: [dir("api"), file("root.md", 950)],
    [`${REPO}/.agents/store/plans/api`]: [file("a.md", 940)],
    [`${REPO}/.agents/store/reports`]: [file("c.md", 930)],
  };
  const files: Record<string, string> = {
    [`${REPO}/.agents/store/plans/root.md`]: "# Root\n",
    [`${REPO}/.agents/store/plans/api/a.md`]: "# A\n",
    [`${REPO}/.agents/store/reports/c.md`]: "# C\n",
  };
  const t = tab({ host: fake({ tree, files }) });
  await look(t);
  const rows = () => t.controller.rows(t.view.panel).map((row) => row.id);

  // The first look is the roots and their counts: nothing has been opened.
  expect(rows()).toEqual(["store:plans", "store:reports"]);
  // Right opens a root, and a second right steps into its first child: a folder before a file.
  t.view.panel.tabs.files.cursor = "store:plans";
  t.controller.right(t.view.panel);
  expect(t.view.panel.tabs.files.opened).toEqual(["store:plans"]);
  expect(rows()).toEqual([
    "store:plans",
    "store:plans/api",
    "store:plans/root.md",
    "store:reports",
  ]);
  t.controller.right(t.view.panel);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans/api");

  // Right opens the folder the keys are on, then steps into it; left closes it, then steps out.
  expect(t.controller.right(t.view.panel)).toBe(true);
  expect(rows()).toContain("store:plans/api/a.md");
  expect(t.view.panel.tabs.files.opened).toContain("store:plans/api");
  t.controller.right(t.view.panel);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans/api/a.md");
  t.controller.left(t.view.panel);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans/api");
  t.controller.left(t.view.panel);
  expect(t.view.panel.tabs.files.opened).not.toContain("store:plans/api");
  expect(rows()).not.toContain("store:plans/api/a.md");
  // A closed folder's `left` is the folder that holds it; a root has nowhere to go.
  t.controller.left(t.view.panel);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans");
  expect(t.controller.left(t.view.panel)).toBe(true);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans");
  expect(t.view.panel.tabs.files.opened).toEqual([]);

  // Up and down walk folders and files alike; Enter opens a folder, and reads a note.
  t.view.panel.tabs.files.cursor = null;
  expect(t.controller.move(t.view.panel, 1)).toBe("store:plans");
  t.controller.enter(t.spawn, t.view.panel);
  await settle();
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans");
  expect(t.view.panel.reader).toBeNull();
  expect(t.view.panel.tabs.files.opened).toEqual(["store:plans"]);
  t.controller.move(t.view.panel, 1);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans/api");
  t.controller.enter(t.spawn, t.view.panel);
  await settle();
  expect(t.view.panel.tabs.files.opened).toEqual(["store:plans", "store:plans/api"]);
  t.controller.move(t.view.panel, 1);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans/api/a.md");
  t.controller.enter(t.spawn, t.view.panel);
  await settle();
  expect(t.view.panel.reader?.body).toEqual({ text: "# A\n" });
  // Walking on from a note being read stays on notes, and reads the next one in place.
  expect(t.controller.move(t.view.panel, 1, true)).toBe("store:plans/root.md");
  t.controller.enter(t.spawn, t.view.panel);
  await settle();
  expect(t.view.panel.reader?.body).toEqual({ text: "# Root\n" });
  // A click on a folder's row is the same as Enter on it.
  expect(t.controller.toggle(t.view.panel, "store:reports")).toBe(true);
  expect(t.view.panel.tabs.files.opened).toContain("store:reports");
  // One control opens every folder, and one closes them all again.
  t.controller.expandAll(t.view.panel);
  expect(rows()).toContain("store:plans/api/a.md");
  expect(rows()).toContain("store:reports/c.md");
  t.controller.collapseAll(t.view.panel);
  expect(rows()).toEqual(["store:plans", "store:reports"]);
  // A folder that cannot be read has no rows at all, and Enter has nothing to do.
  const nowhere = tab({ host: fake({ tree }), follow: { cwd: "/srv/api", machine: "vps" } });
  await look(nowhere);
  expect(nowhere.controller.rows(nowhere.view.panel)).toEqual([]);
  expect(nowhere.controller.enter(nowhere.spawn, nowhere.view.panel)).toBe(false);
});

test("a search opens the folders above its matches, and leaves the saved folds alone", async () => {
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans")],
    [`${REPO}/.agents/store/plans`]: [dir("api"), file("root.md", 950)],
    [`${REPO}/.agents/store/plans/api`]: [dir("v2"), file("a.md", 940)],
    [`${REPO}/.agents/store/plans/api/v2`]: [file("budget.md", 930)],
  };
  const t = tab({ host: fake({ tree }) });
  await look(t);
  // The first look: the root, shut. A search must not open anything that is saved.
  expect(t.controller.rows(t.view.panel).map((row) => row.id)).toEqual(["store:plans"]);

  // A search for the deepest note draws it with the folders above it open, though the fold says shut.
  t.view.panel.query = "budget";
  t.view.panel.hits = {
    rev: snapshot(t).rev,
    key: "/repo",
    query: "budget",
    scanned: 1,
    held: false,
    hits: [
      {
        note: {
          id: "plans:plans/api/v2/budget.md",
          name: "api/v2/budget.md",
          file: "",
          kind: "markdown",
          at: 1,
        },
        path: "plans/api/v2/budget.md",
        where: "name",
      },
    ],
  };
  const ids = t.controller.rows(t.view.panel).map((row) => row.id);
  expect(ids).toEqual([
    "store:plans",
    "store:plans/api",
    "store:plans/api/v2",
    "store:plans/api/v2/budget.md",
  ]);
  // The answer expanded nothing that is saved: the folds are still as they were.
  expect(t.view.panel.tabs.files.opened).toEqual([]);
  // Enter on a search's folder steps into it rather than closing it.
  t.view.panel.tabs.files.cursor = "store:plans/api";
  t.controller.enter(t.spawn, t.view.panel);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans/api/v2");
  // So does a click: it moves the keys to the folder, then to its first child, and writes no fold.
  expect(t.controller.clickFolder(t.view.panel, "store:plans")).toBe(true);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans/api");
  expect(t.view.panel.tabs.files.opened).toEqual([]);
  // A file's row is not a folder's: a click there is not a fold either way.
  expect(t.controller.clickFolder(t.view.panel, "store:plans/api/v2/budget.md")).toBe(false);
  // With the search gone, the manual fold is what is drawn again.
  t.view.panel.query = "";
  t.view.panel.hits = null;
  expect(t.controller.rows(t.view.panel).map((row) => row.id)).toEqual(["store:plans"]);
  // With the search gone, a click on the same folder folds again: the answer had not written it.
  expect(t.controller.clickFolder(t.view.panel, "store:plans")).toBe(true);
  expect(t.view.panel.tabs.files.opened).toEqual(["store:plans"]);
});

test("folds and the keyboard's place are the repository's, and another one starts fresh", async () => {
  const other = "/other";
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans")],
    [`${REPO}/.agents/store/plans`]: [dir("api"), file("a.md", 950)],
    [`${REPO}/.agents/store/plans/api`]: [file("deep.md", 940)],
    [`${other}/.agents/store`]: [dir("plans")],
    [`${other}/.agents/store/plans`]: [file("a.md", 940)],
  };
  const host = fake({ tree });
  const baseRun = host.run;
  host.run = async (argv: string[]) => {
    const cwd = argv[4];
    if (cwd === other)
      return { exitCode: 0, stdout: `${linkFor(other, { id: "other-9f8e7d6c", main: other })}\n` };
    return baseRun(argv);
  };
  const t = tab({ host });
  await look(t);
  expect(snapshot(t).repo).toBe("id:shop-1a2b3c4d");
  t.controller.toggle(t.view.panel, "store:plans");
  t.controller.move(t.view.panel, 1);
  expect(t.view.panel.tabs.files.opened).toEqual(["store:plans"]);
  expect(t.view.panel.tabs.files.cursor).toBe("store:plans");

  // Another repository: the same folder names are folders of their own, so they start as they do
  // for the first time, and the keys start again.
  await look(t, { cwd: other, machine: null });
  t.controller.revalidate(t.spawn, t.view.panel);
  expect(t.view.panel.tabs.files.opened).toEqual([]);
  expect(t.view.panel.tabs.files.cursor).toBeNull();
  expect(t.view.panel.repo).toBe("id:other-9f8e7d6c");
});

test("what an action says is quiet when it worked, and a warning when it did not", async () => {
  const note: Note = {
    id: "plans:retry-after.md",
    name: "retry-after.md",
    file: `${STORE}/plans/retry-after.md`,
    kind: "markdown",
    at: 950,
  };

  // No `open.json` and nothing installed that takes a file: there is nothing to open it in.
  const bare = tab({ host: fake({ tree: storeTree() }) });
  await look(bare);
  bare.controller.hand(bare.spawn, bare.view.panel, note, "app");
  await settle();
  expect(bare.view.panel.said?.warn).toBe(true);

  // An app that is there: said quietly, in the text colour, not the warning one.
  const openJson = JSON.stringify({
    apps: [{ id: "ed", label: "Ed", command: "ed", file: ["{file}"] }],
  });
  const files = { [`${HOME}/.config/agents/open.json`]: openJson };
  const opens = Object.assign(fake({ tree: storeTree(), files }), {
    run: async (argv: string[]) => ({
      exitCode: 0,
      stdout: argv[2]?.includes("command -v") ? "c\ted\t/usr/bin/ed\n" : "",
    }),
  });
  const opened = tab({ host: opens });
  await look(opened);
  opened.controller.hand(opened.spawn, opened.view.panel, note, "app");
  await settle();
  expect(opened.view.panel.said).toEqual({ text: "Opened in Ed.", warn: false });
});

test("a worktree of the same repository shares its count and its settling", async () => {
  const worktree = `${REPO}-feature`;
  const tree: Tree = {
    [STORE]: [dir("plans")],
    [`${STORE}/plans`]: [file("plan.md", 900)],
  };
  const real: Record<string, string> = {
    [`${REPO}/.agents/store`]: STORE,
    [`${worktree}/.agents/store`]: STORE,
  };
  const host = fake({ tree, real });
  const baseRun = host.run;
  host.run = async (argv: string[]) => {
    const cwd = argv[4];
    if (cwd === REPO || cwd === worktree)
      return {
        exitCode: 0,
        stdout: [
          `root\t${cwd}`,
          `main\t${REPO}`,
          "id\tshop-1a2b3c4d",
          `store\t${STORE}`,
          "state\tok",
        ].join("\n"),
      };
    return baseRun(argv);
  };

  const t = tab({ host });
  await look(t);
  expect(snapshot(t).badge).toBe(0);

  // Written in the meantime: news from the worktree too.
  now += EVERY + 10_000;
  tree[STORE] = [...(tree[STORE] as Entry[]), file("new.md", now)];
  await look(t, { cwd: worktree, machine: null });
  expect(snapshot(t).badge).toBe(1);

  // Opened in the worktree: the main checkout has no news either.
  t.view.follow = { cwd: worktree, machine: null };
  t.view.open = true;
  t.controller.tick(t.spawn);
  expect(snapshot(t).badge).toBe(0);
  await settle();
  await look(t, { cwd: REPO, machine: null });
  expect(snapshot(t).badge).toBe(0);
});
