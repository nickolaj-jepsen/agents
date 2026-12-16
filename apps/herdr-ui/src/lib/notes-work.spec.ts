import { expect, test } from "vitest";
import { createNotes, followKey, followOf } from "../mods/notes/work.js";

// The Notes tab runs the notes plugin's own steps (`./gather.js`, generated from
// `plugins/notes/src/lib`), over a `Host` this file fakes: a folder tree with each file's time, and
// the link script's answer. What is held here is the tab's own part — which folder is followed,
// what a repository's first sighting means for the count, and that a remote space is never read
// as this computer's.
//
// The steps are plain JavaScript, which Herdr loads as it is, so what they answer is named here
// rather than inferred: these are the fields the tab reads of them.
type Note = { id: string; name: string; file: string; kind: "markdown" | "html"; at: number };
type Group = { label: string; notes: Note[]; artefacts: number; isMemory?: boolean };
type Snapshot = {
  key: string;
  repo?: string;
  cwd: string | null;
  machine: string | null;
  place: "store" | "outside" | "none";
  notice?: string;
  unsupported?: string;
  groups: Group[];
  shelf?: string;
  memory?: string;
  badge: number;
  newest?: Note;
};
type Follow = { cwd: string | null; machine: string | null; space?: string | null };
type Entry = { name: string; kind: "file" | "dir" | "other"; mtimeMs: number };
type Tree = Record<string, Entry[]>;
type Files = Record<string, string>;

const HOME = "/home/n";
const STORES = "/data/agents/store";
const STORE = `${STORES}/shop-1a2b3c4d`;
const REPO = "/repo";

const file = (name: string, mtimeMs: number): Entry => ({ name, kind: "file", mtimeMs });
const dir = (name: string): Entry => ({ name, kind: "dir", mtimeMs: 0 });

/** Adds an entry of `folder`, which a test writes to after a first load. */
function put(tree: Tree, folder: string, entry: Entry) {
  tree[folder] = [...(tree[folder] ?? []), entry];
}

/** The link script's answer for this checkout, in a store that is simply there. */
const linked = (state = "ok") =>
  [
    `root\t${REPO}`,
    `main\t${REPO}`,
    "id\tshop-1a2b3c4d",
    `store\t${STORE}`,
    ...(state === "conflict" ? ["count\t2"] : []),
    ...(state === "failed" ? ["detail\tcannot create the store"] : []),
    `state\t${state}`,
  ].join("\n");

/** The link script's answer for `cwd`, in the repository whose store is `id` (its common git dir). */
const linkFor = (cwd: string, { id = "shop-1a2b3c4d", main = REPO, state = "ok" } = {}) =>
  [`root\t${cwd}`, `main\t${main}`, `id\t${id}`, `store\t${STORES}/${id}`, `state\t${state}`].join(
    "\n",
  );

/** What `stat` answers in these fakes: a file `files` holds, or a folder (the checkout's link among them). */
type Stat = { kind: "file" | "dir" | "other"; size: number; realPath?: string };

/** A host over `tree` and `files`: the link script answers `ensure`, and a link leads to `real`'s answer, else itself. */
function fake({
  tree = {} as Tree,
  files = {} as Files,
  ensure = linked(),
  real = {} as Record<string, string>,
  calls = [] as string[][],
} = {}) {
  return {
    calls,
    run: async (argv: string[]) => {
      calls.push(argv);
      return argv[0] === "sh" && argv[1] === "-c"
        ? { exitCode: 0, stdout: `${ensure}\n` }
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

type Fake = ReturnType<typeof fake>;
type Tab = ReturnType<typeof createNotes>;

/** The environment the notes plugin keeps its files by, as the host would read it. */
const env = async () => ({ HOME, XDG_DATA_HOME: "/data" });
const notes = (host: Fake, clock: () => number): Tab =>
  createNotes({ host, home: HOME, env, clock });

const load = async (tab: Tab, follow: Follow): Promise<Snapshot> =>
  (await tab.load(follow)) as Snapshot;

// `followOf` reads what a mod reads of Herdr's own state; what a test hands it is named here.
type Space = { id: string; active: boolean; folder: string; machine: string | null };
type Pane = { pane: string; cwd: string };
const follow = followOf as unknown as (state: {
  spaces?: Space[];
  panes?: Pane[];
  focused?: {
    pane: string | null;
    terminal?: string | null;
    shown?: string | null;
    cwd?: string | null;
  } | null;
}) => Follow;

test("the focused pane's folder is followed, and a space on another machine is not", () => {
  expect(
    follow({
      spaces: [{ id: "s1", active: true, folder: "/space", machine: null }],
      panes: [{ pane: "p1", cwd: "/repo/sub" }],
      focused: { pane: "p1" },
    }),
  ).toEqual({ cwd: "/repo/sub", machine: null, space: "s1" });
  // No pane to ask: the shown space's own folder, without its trailing slash.
  expect(
    follow({ spaces: [{ id: "s1", active: true, folder: "/space/", machine: null }], panes: [] }),
  ).toEqual({ cwd: "/space", machine: null, space: "s1" });
  // A terminal shown in a layout block of another machine: no pane, and an address that says so.
  expect(
    follow({
      spaces: [{ id: "s1", active: true, folder: "/space", machine: null }],
      focused: { pane: null, terminal: "vps/t7", cwd: "/srv/api" },
    }),
  ).toEqual({ cwd: "/srv/api", machine: "vps", space: "s1" });
  // A space on a machine of its own: the folder is there, not here.
  const remote = follow({
    spaces: [{ id: "s2", active: true, folder: "/srv/api", machine: "vps" }],
    panes: [],
  });
  expect(remote).toEqual({ cwd: "/srv/api", machine: "vps", space: "s2" });
  expect(followKey(remote)).toBe("vps:/srv/api");
});

test("a folder that cannot be read leaves none of the last repository's notes behind", async () => {
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans")],
    [`${REPO}/.agents/store/plans`]: [file("plan.md", 900)],
  };
  const host = fake({ tree });
  const tab = notes(host, () => 1000);

  const local = await load(tab, { cwd: REPO, machine: null });
  expect(local.groups.map((group) => group.notes.length)).toEqual([1]);
  expect((tab.snapshot() as Snapshot).key).toBe(REPO);

  // A space on another machine: the tab says so, and the last repository's notes are gone from
  // what it draws, not kept under a notice.
  const remote = await load(tab, { cwd: "/srv/api", machine: "vps" });
  expect(remote.unsupported).toBe("Notes is local only: /srv/api is on vps.");
  expect(remote.groups).toEqual([]);
  expect(tab.snapshot()).toMatchObject({
    key: "vps:/srv/api",
    cwd: "/srv/api",
    groups: [],
    shelf: undefined,
    memory: undefined,
    badge: 0,
    unsupported: "Notes is local only: /srv/api is on vps.",
  });

  // A space with no folder at all: still nothing of the one before.
  const nowhere = await load(tab, { cwd: null, machine: null });
  expect(nowhere.groups).toEqual([]);
  expect(nowhere.unsupported).toBeUndefined();
  expect(tab.snapshot()).toMatchObject({ key: "", cwd: null, place: "none", groups: [] });

  // And back: the repository is its own store again.
  const again = await load(tab, { cwd: REPO, machine: null });
  expect(again.groups.map((group) => group.label)).toEqual(["plans"]);
  expect((tab.snapshot() as Snapshot).key).toBe(REPO);
});

test("an answer for a folder the tab has left arrives, but does not take what is shown", async () => {
  const other = "/other";
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans")],
    [`${REPO}/.agents/store/plans`]: [file("plan.md", 900)],
    [`${other}/.agents/store`]: [dir("reports")],
    [`${other}/.agents/store/reports`]: [file("audit.md", 900)],
  };
  const host = fake({ tree });
  const base = host.run;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  // Each folder is its own repository, and the first one's link script is slow: its answer comes
  // after the second folder's.
  host.run = async (argv: string[]) => {
    const cwd = argv[4];
    if (cwd === REPO) await held;
    if (cwd === other)
      return {
        exitCode: 0,
        stdout: [
          `root\t${other}`,
          `main\t${other}`,
          "id\tother",
          `store\t${other}/store`,
          "state\tok",
        ].join("\n"),
      };
    return base(argv);
  };
  const tab = notes(host, () => 1000);

  const first = tab.load({ cwd: REPO, machine: null });
  const second = tab.load({ cwd: other, machine: null });
  expect(((await second) as Snapshot).key).toBe(other);
  expect((tab.snapshot() as Snapshot).key).toBe(other);

  release();
  const old = (await first) as Snapshot;
  // The first folder's answer still comes back to whoever asked for it...
  expect(old.key).toBe(REPO);
  expect(old.groups.map((group) => group.label)).toEqual(["plans"]);
  // ...and what the tab shows is still the second folder's.
  expect((tab.snapshot() as Snapshot).key).toBe(other);
  expect((tab.snapshot() as Snapshot).groups.map((group) => group.label)).toEqual(["reports"]);
});

test("a remote space is said to be unsupported, and nothing is read for it", async () => {
  const host = fake();
  const snapshot = await load(
    notes(host, () => 1000),
    {
      cwd: "/srv/api",
      machine: "vps",
      space: "s2",
    },
  );
  expect(snapshot.unsupported).toBe("Notes is local only: /srv/api is on vps.");
  expect(snapshot.groups).toEqual([]);
  // Never a fallback to a folder of the same name on this computer.
  expect(host.calls).toEqual([]);
});

test("the store's folder is asked for once the link is wanted, not before", async () => {
  const host = fake();
  let asked = 0;
  const tab = createNotes({
    host,
    home: HOME,
    env: async () => {
      asked += 1;
      return { HOME, XDG_DATA_HOME: "/data" };
    },
    clock: () => 1000,
  });
  await tab.load({ cwd: "/srv/api", machine: "vps" });
  // A remote space never reaches a store, so the environment is never asked for.
  expect(asked).toBe(0);
  await tab.load({ cwd: REPO, machine: null });
  expect(asked).toBe(1);
});

test("a folder in no repository says so, and its store is never linked", async () => {
  const host = fake({ ensure: "state\tnot-git" });
  const snapshot = await load(
    notes(host, () => 1000),
    { cwd: "/tmp/scratch", machine: null },
  );
  expect(snapshot.place).toBe("outside");
  expect(snapshot.notice).toBeUndefined();
  expect(snapshot.groups).toEqual([]);
  expect(host.calls).toHaveLength(1);
});

test("the store is linked with the plugin's own script, in the folder it lives in", async () => {
  const host = fake();
  const snapshot = await load(
    notes(host, () => 1000),
    { cwd: REPO, machine: null },
  );
  const [argv] = host.calls;
  // `ensureArgv`: sh -c <script> sh <checkout> <the folder every store is in>
  expect(argv?.slice(0, 3)).toEqual(["sh", "-c", argv?.[2]]);
  expect(argv?.slice(3)).toEqual(["sh", REPO, STORES]);
  expect(argv?.[2]).toContain("agents-store-id");
  expect(snapshot.place).toBe("store");
  expect(snapshot.notice).toBeUndefined();
  expect(snapshot.shelf).toBe(`${REPO}/.agents/store`);
});

test("a store another session holds is said so, and is asked about again later", async () => {
  const host = fake({ ensure: "state\tbusy" });
  const tab = notes(host, () => 1000);
  const snapshot = await load(tab, { cwd: REPO, machine: null });
  expect(snapshot.place).toBe("none");
  expect(snapshot.notice).toBe(
    "Another session is setting up this repository's store. Open Notes again in a moment.",
  );
  // The back-off: asking again at once answers from what is known, without running the script.
  const asked = host.calls.length;
  await load(tab, { cwd: REPO, machine: null });
  expect(host.calls.length).toBe(asked);
  // The tab was opened: `/notes` asks again at once, whatever the back-off says.
  await tab.load({ cwd: REPO, machine: null }, { fresh: true });
  expect(host.calls.length).toBe(asked + 1);
});

test("a repository's own folder is left alone, and is listed with the notice it earned", async () => {
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans")],
    [`${REPO}/.agents/store/plans`]: [file("retry-after.md", 900_000)],
  };
  const host = fake({ tree, ensure: linked("tracked") });
  const snapshot = await load(
    notes(host, () => 1_000_000),
    { cwd: REPO, machine: null },
  );
  expect(snapshot.notice).toBe(
    ".agents/store is tracked by git, so notes written there stay in this checkout.",
  );
  expect(snapshot.groups.map((group) => group.label)).toEqual(["plans"]);
});

test("a store that could not be made keeps what it says", async () => {
  const host = fake({ ensure: linked("failed") });
  const snapshot = await load(
    notes(host, () => 1000),
    { cwd: REPO, machine: null },
  );
  expect(snapshot.place).toBe("none");
  expect(snapshot.notice).toBe("Couldn't set up the store: cannot create the store.");
});

test("the store's folders are the list, and Claude's memory comes last as its own", async () => {
  const memory = `${HOME}/.claude/projects/-repo/memory`;
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [dir("plans"), dir("reports"), file("loose.md", 800_000)],
    [`${REPO}/.agents/store/plans`]: [file("retry-after.md", 900_000)],
    [`${REPO}/.agents/store/reports`]: [file("audit.md", 700_000), file("shot.png", 700_000)],
    [memory]: [file("MEMORY.md", 600_000)],
  };
  const files: Files = {
    [`${REPO}/.claude/settings.local.json`]: JSON.stringify({
      autoMemoryDirectory: "~/.claude/projects/-repo/memory",
    }),
  };
  const snapshot = await load(
    notes(fake({ tree, files }), () => 1_000_000),
    {
      cwd: REPO,
      machine: null,
    },
  );
  expect(snapshot.memory).toBe(memory);
  expect(snapshot.groups.map((group) => group.label)).toEqual([
    "plans",
    "store",
    "reports",
    "memory",
  ]);
  const [plans, store, reports, remembered] = snapshot.groups as [Group, Group, Group, Group];
  expect(plans.isMemory).toBeUndefined();
  expect(store.label).toBe("store");
  expect(reports.artefacts).toBe(1);
  expect(remembered.isMemory).toBe(true);
  expect(remembered.notes.map((note) => note.name)).toEqual(["MEMORY.md"]);
});

test("a repository is counted from when this session first saw it, and opening the tab settles it", async () => {
  let now = 5_000_000;
  const tree: Tree = { [`${REPO}/.agents/store`]: [file("old.md", now - 100_000)] };
  const tab = notes(fake({ tree }), () => now);

  // First sighting: the note that was already there is not news.
  expect((await load(tab, { cwd: REPO, machine: null })).badge).toBe(0);

  // One written while the tab is closed; the store is shared by every worktree of the repository.
  now += 10_000;
  put(tree, `${REPO}/.agents/store`, file("new.md", now));
  const two = await load(tab, { cwd: REPO, machine: null });
  expect(two.badge).toBe(1);
  expect(two.newest?.name).toBe("new.md");

  // Opening the tab clears it, and reading is the baseline from then on.
  expect(tab.opened({ cwd: REPO, machine: null })).toBe(true);
  expect((tab.snapshot() as Snapshot).badge).toBe(0);
  expect((await load(tab, { cwd: REPO, machine: null })).badge).toBe(0);

  // A note written after the open is news again.
  now += 10_000;
  put(tree, `${REPO}/.agents/store`, file("later.md", now));
  expect((await load(tab, { cwd: REPO, machine: null })).badge).toBe(1);
});

test("a load that answers after the tab was opened counts from the open, not from before it", async () => {
  let now = 1_000_000;
  const tree: Tree = { [`${REPO}/.agents/store`]: [file("old.md", now - 1000)] };
  const host = fake({ tree });
  const tab = notes(host, () => now);
  await load(tab, { cwd: REPO, machine: null });

  // From here the store's listing waits, so the load answers after the person opens the tab.
  const listing = host.list;
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  host.list = async (folder: string) => {
    if (folder === `${REPO}/.agents/store`) await gate;
    return listing(folder);
  };

  now += 10_000;
  put(tree, `${REPO}/.agents/store`, file("new.md", now));
  const pending = load(tab, { cwd: REPO, machine: null });
  now += 1000;
  // Opened while the store was being read: what is there is read, not news — even by the load
  // that had already begun.
  // Nothing has been drawn for this folder yet, so there is no count to clear; the open settles
  // the repository all the same, and the load that had begun must count from it.
  expect(tab.opened({ cwd: REPO, machine: null })).toBe(false);
  release();
  const answered = await pending;
  expect(answered.badge).toBe(0);
  expect(answered.newest).toBeUndefined();
  // The next load counts from the open.
  now += 10_000;
  put(tree, `${REPO}/.agents/store`, file("later.md", now));
  expect((await load(tab, { cwd: REPO, machine: null })).badge).toBe(1);
});

test("another repository starts over: its notes are never counted before it is followed", async () => {
  let now = 1_000_000;
  const other = "/other";
  const tree: Tree = {
    [`${REPO}/.agents/store`]: [file("a.md", now + 1)],
    [`${other}/.agents/store`]: [file("b.md", now + 2)],
  };
  const host = fake({ tree });
  const base = host.run;
  // Two repositories, each with its own store: the first is the fixture's, the second its own.
  host.run = async (argv: string[]) => {
    const cwd = argv[4];
    if (cwd === REPO) return { exitCode: 0, stdout: `${linkFor(REPO)}\n` };
    if (cwd === other)
      return { exitCode: 0, stdout: `${linkFor(other, { id: "other-9f8e7d6c", main: other })}\n` };
    return base(argv);
  };
  const tab = notes(host, () => now);

  expect((await load(tab, { cwd: REPO, machine: null })).badge).toBe(1);
  now += 10_000;
  // The repository that was not followed yet: its notes are old news, whatever their times.
  const switched = await load(tab, { cwd: other, machine: null });
  expect(switched.key).toBe(other);
  expect(switched.badge).toBe(0);
  // Back again: the session's baseline stands, and what came in meanwhile is counted.
  now += 10_000;
  put(tree, `${REPO}/.agents/store`, file("c.md", now));
  expect((await load(tab, { cwd: REPO, machine: null })).badge).toBe(2);
});

test("a repository counts one set of notes from every worktree, and opening one settles them all", async () => {
  const worktree = `${REPO}-feature`;
  const tree: Tree = {
    [STORE]: [dir("plans"), file("loose.md", 900)],
    [`${STORE}/plans`]: [file("plan.md", 950)],
  };
  // Both checkouts' links land in the one store of the repository, as the plugin's script makes them.
  const host = fake({
    tree,
    real: { [`${REPO}/.agents/store`]: STORE, [`${worktree}/.agents/store`]: STORE },
  });
  const base = host.run;
  host.run = async (argv: string[]) => {
    const cwd = argv[4];
    if (cwd === REPO || cwd === worktree)
      return { exitCode: 0, stdout: `${linkFor(cwd, { main: REPO })}\n` };
    // A folder in no repository has no store to share, and only itself to count.
    if (cwd === "/elsewhere") return { exitCode: 0, stdout: "state\tnot-git\n" };
    return base(argv);
  };
  let now = 1_000_000;
  const tab = notes(host, () => now);

  // Seen from the main checkout: what is there is old news.
  const main = await load(tab, { cwd: REPO, machine: null });
  expect(main.badge).toBe(0);
  expect(main.repo).toBe("id:shop-1a2b3c4d");

  // A note written in the meantime is news from the worktree too: one repository, one count.
  now += 10_000;
  put(tree, STORE, file("new.md", now));
  const feature = await load(tab, { cwd: worktree, machine: null });
  expect(feature.key).toBe(worktree);
  expect(feature.repo).toBe(main.repo);
  expect(feature.badge).toBe(1);

  // Opening the tab in the worktree settles the repository, so the main checkout has no news either.
  expect(tab.opened({ cwd: worktree, machine: null })).toBe(true);
  expect((await load(tab, { cwd: REPO, machine: null })).badge).toBe(0);

  // Another repository is still its own count, from its own first sighting.
  now += 10_000;
  const elsewhere = await load(tab, { cwd: "/elsewhere", machine: null });
  expect(elsewhere.repo).toBe(`follow:/elsewhere`);
  expect(elsewhere.badge).toBe(0);
});

test("a terminal another machine is shown through is not read as a folder here", () => {
  // A pane showing a terminal from elsewhere (`terminal.show`, a peek): `shown` names it, and the
  // folder it stands in is on that machine.
  expect(
    follow({
      spaces: [{ id: "s1", active: true, folder: "/space", machine: null }],
      panes: [{ pane: "p1", cwd: "/repo" }],
      focused: { pane: "p1", shown: "vps/t7" },
    }),
  ).toEqual({ cwd: "/repo", machine: "vps", space: "s1" });
  // The same terminal, shown locally, is this computer's, and the pane's folder is read as usual.
  expect(
    follow({
      spaces: [{ id: "s1", active: true, folder: "/space", machine: null }],
      panes: [{ pane: "p1", cwd: "/repo" }],
      focused: { pane: "p1", shown: "t7" },
    }),
  ).toEqual({ cwd: "/repo", machine: null, space: "s1" });
});

test("a note is handed to your editor through open.json, and the browser for an HTML one", async () => {
  const open = {
    apps: [{ id: "ed", label: "Ed", command: "ed", file: ["{file}"], url: ["{url}"] }],
  };
  // Found where the plugin looks for it: no XDG_CONFIG_HOME, so under the home's `.config`.
  const host = fake({ files: { [`${HOME}/.config/agents/open.json`]: JSON.stringify(open) } });
  // The probe answers `c<TAB>command<TAB>path` for what is installed; the launch prints nothing.
  host.run = async (argv: string[]) => {
    host.calls.push(argv);
    const probed = argv[2]?.includes("command -v") ? "c\ted\t/usr/bin/ed\n" : "";
    return { exitCode: 0, stdout: probed };
  };
  const tab = notes(host, () => 1000);
  const note: Note = {
    id: "plans:retry-after.md",
    name: "retry-after.md",
    file: `${STORE}/plans/retry-after.md`,
    kind: "markdown",
    at: 1000,
  };
  expect(await tab.hand(note, "app")).toEqual({ app: "Ed" });
  expect((host.calls.at(-1) as string[]).slice(-2)).toEqual(["/usr/bin/ed", note.file]);
  expect(await tab.hand({ ...note, kind: "html" }, "browser")).toEqual({ app: "Ed" });
  expect((host.calls.at(-1) as string[]).at(-1)).toBe(`file://${STORE}/plans/retry-after.md`);
});

test("a note too large to read says so instead of being read", async () => {
  const host = fake();
  const tab = notes(host, () => 1000);
  const note: Note = {
    id: "plans:big.md",
    name: "big.md",
    file: `${STORE}/plans/big.md`,
    kind: "markdown",
    at: 1000,
  };
  host.stat = async () => ({ kind: "file", size: 3 * 1024 * 1024 });
  expect(await tab.read(note)).toEqual({
    problem: "This note is 3.0 MiB, too large to read here. Open hands it to an app.",
  });
  host.stat = async () => ({ kind: "file", size: 10 });
  host.read = async () => "hello";
  expect(await tab.read(note)).toEqual({ text: "hello", raw: "hello" });
});

test("a folder that can't be listed fails the load when notes of it were shown, and counts as empty when none were", async () => {
  const tree: Tree = {
    [STORE]: [file("a.md", 1), dir("plans")],
    [`${STORE}/plans`]: [file("b.md", 1)],
  };
  const host = fake({ tree, real: { [`${REPO}/.agents/store`]: STORE } });
  const refused = new Set<string>();
  const list = host.list;
  host.list = async (folder) => {
    if (refused.has(folder)) throw new Error(`Couldn't list ${folder}.`);
    return list(folder);
  };
  const tab = notes(host, () => 10);
  const follow = { cwd: REPO, machine: null };
  const names = (shown: unknown) =>
    (shown as Snapshot).groups.flatMap((group) => group.notes.map((note) => note.name));
  expect(names(await load(tab, follow))).toHaveLength(2);

  refused.add(STORE);
  await expect(load(tab, follow)).rejects.toThrow(`Couldn't list ${STORE}.`);
  expect(names(tab.snapshot())).toHaveLength(2);

  refused.clear();
  refused.add(`${STORE}/plans`);
  await expect(load(tab, follow)).rejects.toThrow(`Couldn't list ${STORE}/plans.`);
  expect(names(tab.snapshot())).toHaveLength(2);

  // Never seen with notes: a folder this user can't enter doesn't hold up the rest of the store.
  const fresh = notes(host, () => 10);
  expect(names(await load(fresh, follow))).toHaveLength(1);
  expect(names(await load(fresh, follow))).toHaveLength(1);
});
