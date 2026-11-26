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
  folded: string[];
  cursor: string | null;
  repo?: string;
};
const panelState = () => createPanel() as Panel;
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

/** A host over `tree` and `files`, the link script answering for `REPO`. */
function fake({ tree = {} as Tree, files = {} as Record<string, string> } = {}) {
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
    realPath: async (path: string) => path,
    size: async (path: string) => (path in files ? (files[path] as string).length : undefined),
    read: async (path: string) => {
      if (!(path in files)) throw new Error("no such file");
      return files[path] as string;
    },
    config: async (): Promise<{ text?: string; platform: "linux" | "mac" }> => ({
      platform: "linux",
    }),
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
  const host = fake({ tree, files });
  const baseRun = host.run;
  const baseReal = host.realPath;
  const real: Record<string, string> = {
    [`${REPO}/.agents/store`]: STORE,
    [`${worktree}/.agents/store`]: STORE,
  };
  host.run = async (argv: string[]) => {
    const cwd = argv[4];
    if (cwd === REPO || cwd === worktree)
      return { exitCode: 0, stdout: `${linkFor(cwd, { main: REPO })}\n` };
    return baseRun(argv);
  };
  host.realPath = async (path: string) => real[path] ?? baseReal(path);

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
  host.size = async () => 10;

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

test("a folder folds away and the keyboard walks what is left, opening what it lands on", async () => {
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans"), dir("reports")],
    [`${REPO}/.agents/store/plans`]: [file("a.md", 950), file("b.md", 940)],
    [`${REPO}/.agents/store/reports`]: [file("c.md", 930)],
  };
  const files: Record<string, string> = {
    [`${REPO}/.agents/store/plans/a.md`]: "# A\n",
    [`${REPO}/.agents/store/plans/b.md`]: "# B\n",
    [`${REPO}/.agents/store/reports/c.md`]: "# C\n",
  };
  const t = tab({ host: fake({ tree, files }) });
  await look(t);
  expect(groups(t).map((group) => group.label)).toEqual(["plans", "reports"]);

  // Folded: the folder keeps its heading, its notes are not drawn nor walked.
  expect(t.controller.fold(t.view.panel, "plans")).toBe(true);
  expect(t.view.panel.folded).toEqual(["plans"]);
  expect(t.controller.move(t.view.panel, 1)).toBe("reports:reports/c.md");
  expect(t.controller.fold(t.view.panel, "plans")).toBe(false);

  // The walk goes down the list in order and stops at its ends.
  t.view.panel.cursor = null;
  expect(t.controller.move(t.view.panel, 1)).toBe("plans:plans/a.md");
  expect(t.controller.move(t.view.panel, 1)).toBe("plans:plans/b.md");
  expect(t.controller.move(t.view.panel, 1)).toBe("reports:reports/c.md");
  expect(t.controller.move(t.view.panel, 1)).toBe("reports:reports/c.md");
  expect(t.controller.move(t.view.panel, -1)).toBe("plans:plans/b.md");

  // Enter reads the note the keyboard is on.
  t.controller.openCursor(t.spawn, t.view.panel);
  await settle();
  expect(t.view.panel.reader?.note.id).toBe("plans:plans/b.md");
  expect(t.view.panel.reader?.body).toEqual({ text: "# B\n" });
  // With no cursor yet, the keys land on the first note the list shows: Enter reads that one.
  t.view.panel.cursor = null;
  expect(t.controller.openCursor(t.spawn, t.view.panel)).toBe(true);
  await settle();
  expect(t.view.panel.reader?.note.id).toBe("plans:plans/a.md");
  // Nothing to open is nothing to do.
  t.view.panel.cursor = "plans:gone.md";
  expect(t.controller.openCursor(t.spawn, t.view.panel)).toBe(false);
});

test("folding and the keyboard's place are the repository's, and another one starts fresh", async () => {
  const other = "/other";
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans")],
    [`${REPO}/.agents/store/plans`]: [file("a.md", 950)],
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
  t.controller.fold(t.view.panel, "plans");
  t.controller.move(t.view.panel, 1);
  expect(t.view.panel.folded).toEqual(["plans"]);

  // Another repository: the same folder label is still a folder of its own, so it opens there, and
  // the cursor starts again.
  await look(t, { cwd: other, machine: null });
  t.controller.revalidate(t.spawn, t.view.panel);
  expect(t.view.panel.folded).toEqual([]);
  expect(t.view.panel.cursor).toBeNull();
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
  const opens = Object.assign(fake({ tree: storeTree() }), {
    config: async () => ({
      text: JSON.stringify({ apps: [{ id: "ed", label: "Ed", command: "ed", file: ["{file}"] }] }),
      platform: "linux",
    }),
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
  const host = fake({ tree });
  const baseRun = host.run;
  const baseReal = host.realPath;
  const real: Record<string, string> = {
    [`${REPO}/.agents/store`]: STORE,
    [`${worktree}/.agents/store`]: STORE,
  };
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
  host.realPath = async (path: string) => real[path] ?? baseReal(path);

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
