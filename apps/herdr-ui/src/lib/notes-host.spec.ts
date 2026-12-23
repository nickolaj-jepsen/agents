import { spawn } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// The Notes tab's host (`mods/notes/host.js`) is the `Host` contract `@agents/notes` runs over
// (`packages/runtime/host/src/contract.ts`), over what Herdr gives a mod. Herdr is faked here by
// what its calls do on this computer — `exec` runs the program, `readTextFile` reads the file —
// over a scratch folder, so the host's own shell lines run for real. The last cases run the
// steps the tab bundles (`@agents/notes/gather.ts`) over this host end to end: a contract change the host does not follow fails
// here, not in Herdr's window.

const herdr = vi.hoisted(() => ({
  env: {} as Record<string, string>,
  home: "",
  platform: "linux" as "linux" | "macos" | "windows",
  hasWindow: true,
}));

vi.mock("herdr", async () => {
  const { execFile } = await import("node:child_process");
  const { readFile } = await import("node:fs/promises");
  return {
    // Rejects when the program cannot start, as Herdr's does; any exit status is an answer.
    exec: (command: string, args: string[] = [], o: { cwd?: string; timeout?: number } = {}) =>
      new Promise((resolve, reject) => {
        execFile(
          command,
          args,
          { cwd: o.cwd, timeout: o.timeout ?? 30_000, env: herdr.env, encoding: "utf8" },
          (error, stdout, stderr) => {
            if (error && typeof error.code !== "number") reject(error);
            else resolve({ code: error ? error.code : 0, stdout, stderr });
          },
        );
      }),
    home: () => herdr.home,
    readTextFile: (path: string) =>
      readFile(path, "utf8").catch((error: { code?: string }) =>
        error.code === "ENOENT" ? null : Promise.reject(error),
      ),
    window: () => (herdr.hasWindow ? { platform: herdr.platform } : null),
  };
});

type Stat = { kind: "file" | "dir" | "other"; size: number; realPath?: string };
type Host = {
  run(argv: string[], o?: { cwd?: string; timeoutMs?: number }): Promise<unknown>;
  stat(path: string): Promise<Stat | undefined>;
  list(dir: string): Promise<{ name: string }[]>;
  tree(dir: string, depth: number): Promise<Map<string, { name: string }[]> | undefined>;
  env(name: string): Promise<string | undefined>;
  read(path: string): Promise<string>;
  platform(): Promise<"linux" | "mac" | "windows" | undefined>;
};

/** Git as a fixture runs it: none of the person's config or hooks. */
const GIT = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "spec",
  GIT_AUTHOR_EMAIL: "spec@example.invalid",
  GIT_COMMITTER_NAME: "spec",
  GIT_COMMITTER_EMAIL: "spec@example.invalid",
};

let scratch: string;
let home: string;

beforeEach(() => {
  // Real, so a path the host answers with every link followed compares equal.
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "notes-host-")));
  home = join(scratch, "home");
  mkdirSync(home);
  herdr.platform = "linux";
  herdr.hasWindow = true;
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/**
 * A fresh `host.js` over Herdr's environment as `env` sets it: the module asks the shell for it once,
 * so each host is loaded anew.
 */
async function hostWith(env: Record<string, string> = {}): Promise<Host> {
  herdr.home = home;
  herdr.env = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, ...GIT, ...env };
  vi.resetModules();
  const { herdrHost } = (await import("../mods/notes/host.js")) as { herdrHost: () => Host };
  return herdrHost();
}

test("a path that is not there is nothing, under a missing folder or a file too", async () => {
  const host = await hostWith();
  writeFileSync(join(scratch, "a-file"), "x");
  expect(await host.stat(join(scratch, "missing"))).toBeUndefined();
  expect(await host.stat(join(scratch, "missing", "deeper"))).toBeUndefined();
  expect(await host.stat(join(scratch, "a-file", "inside"))).toBeUndefined();
});

test("a file, a folder and a link say what they lead to, its size and its real path", async () => {
  const host = await hostWith();
  mkdirSync(join(scratch, "plans"));
  writeFileSync(join(scratch, "plans", "x.md"), "hello\n");
  symlinkSync(join(scratch, "plans"), join(scratch, "store"));
  symlinkSync(join(scratch, "plans", "x.md"), join(scratch, "latest.md"));
  symlinkSync(join(scratch, "nowhere"), join(scratch, "broken"));
  writeFileSync(join(scratch, "tab\tname.md"), "");

  expect(await host.stat(join(scratch, "plans", "x.md"))).toEqual({
    kind: "file",
    size: 6,
    realPath: join(scratch, "plans", "x.md"),
  });
  expect(await host.stat(join(scratch, "plans"))).toMatchObject({
    kind: "dir",
    realPath: join(scratch, "plans"),
  });
  // Every link followed: a link to a folder is that folder, a link to a file that file.
  expect(await host.stat(join(scratch, "store"))).toMatchObject({
    kind: "dir",
    realPath: join(scratch, "plans"),
  });
  expect(await host.stat(join(scratch, "latest.md"))).toEqual({
    kind: "file",
    size: 6,
    realPath: join(scratch, "plans", "x.md"),
  });
  // A link that leads nowhere is something, as on Node: `other`, with no real path.
  expect(await host.stat(join(scratch, "broken"))).toEqual({ kind: "other", size: 0 });
  // An empty file, and a name the line format would split, read whole.
  expect(await host.stat(join(scratch, "tab\tname.md"))).toEqual({
    kind: "file",
    size: 0,
    realPath: join(scratch, "tab\tname.md"),
  });
});

test.skipIf(process.getuid?.() === 0)(
  "a look the system refuses, or that never ran, rejects rather than saying nothing is there",
  async () => {
    const host = await hostWith();
    mkdirSync(join(scratch, "shut"));
    writeFileSync(join(scratch, "shut", "x.md"), "x");
    chmodSync(join(scratch, "shut"), 0o000);
    try {
      await expect(host.stat(join(scratch, "shut", "x.md"))).rejects.toThrow();
    } finally {
      chmodSync(join(scratch, "shut"), 0o755);
    }
    // No shell to ask: the look did not happen.
    herdr.env = { ...herdr.env, PATH: join(scratch, "empty") };
    await expect(host.stat(join(scratch, "shut", "x.md"))).rejects.toThrow();
  },
);

test.skipIf(process.getuid?.() === 0)(
  "a listing that failed rejects, and a folder that is not there is an empty one",
  async () => {
    const host = await hostWith();
    mkdirSync(join(scratch, "shut"));
    writeFileSync(join(scratch, "shut", "x.md"), "x");
    expect(await host.list(join(scratch, "missing"))).toEqual([]);
    expect(await host.list(join(scratch, "shut"))).toHaveLength(1);
    chmodSync(join(scratch, "shut"), 0o000);
    try {
      await expect(host.list(join(scratch, "shut"))).rejects.toThrow("Couldn't list");
    } finally {
      chmodSync(join(scratch, "shut"), 0o755);
    }
    herdr.env = { ...herdr.env, PATH: join(scratch, "empty") };
    await expect(host.list(join(scratch, "shut"))).rejects.toThrow("Couldn't list");
  },
);

test("the tree under a folder lists each folder as listing it alone does, in one process", async () => {
  const host = await hostWith();
  const store = join(scratch, "store");
  mkdirSync(join(store, "plans", "deep", "deeper"), { recursive: true });
  mkdirSync(join(store, ".git", "objects"), { recursive: true });
  mkdirSync(join(store, "empty"));
  writeFileSync(join(store, "loose.md"), "x");
  writeFileSync(join(store, "plans", "a.md"), "x");
  writeFileSync(join(store, "plans", "deep", "b.md"), "x");
  writeFileSync(join(store, "plans", "deep", "deeper", "c.md"), "x");
  writeFileSync(join(store, ".git", "objects", "o"), "x");
  symlinkSync(join(store, "plans"), join(store, "link"));

  const tree = await host.tree(store, 3);
  const byName = (entries: { name: string }[] = []) =>
    [...entries].sort((a, b) => a.name.localeCompare(b.name));
  for (const folder of [
    store,
    join(store, "plans"),
    join(store, "plans", "deep"),
    join(store, "empty"),
  ])
    expect(byName(tree?.get(folder))).toEqual(byName(await host.list(folder)));
  // A folder whose name starts with a dot is listed and not gone into, as the walk passes it by;
  // one at the depth was not gone into either.
  expect(tree?.has(join(store, ".git"))).toBe(true);
  expect(tree?.get(join(store, ".git"))).toEqual([]);
  expect(tree?.has(join(store, "plans", "deep", "deeper"))).toBe(false);
});

test.skipIf(process.getuid?.() === 0)(
  "a tree with a folder that can't be read is no tree, and the walk lists folder by folder",
  async () => {
    const host = await hostWith();
    mkdirSync(join(scratch, "store", "shut"), { recursive: true });
    chmodSync(join(scratch, "store", "shut"), 0o000);
    try {
      expect(await host.tree(join(scratch, "store"), 3)).toBeUndefined();
    } finally {
      chmodSync(join(scratch, "store", "shut"), 0o755);
    }
  },
);

test("a file that goes while its folder is listed doesn't fail the listing", async () => {
  const host = await hostWith();
  const folder = join(scratch, "busy");
  mkdirSync(folder);
  for (let i = 0; i < 400; i++) writeFileSync(join(folder, `${i}.md`), "x");
  // As an agent writes: a file beside the note, then renamed over it, over and over.
  const writer = spawn("sh", [
    "-c",
    'while [ -d "$1" ]; do for i in 1 2 3 4 5 6 7 8; do echo x > "$1/t$i"; done; rm -f "$1"/t*; done',
    "sh",
    folder,
  ]);
  try {
    for (let i = 0; i < 150; i++)
      expect((await host.list(folder)).length).toBeGreaterThanOrEqual(400);
  } finally {
    writer.kill();
  }
}, 30_000);

test("the environment is Herdr's, by the four names the plugin keeps its files by", async () => {
  const host = await hostWith({ XDG_DATA_HOME: "/data", CLAUDE_CONFIG_DIR: "/claude" });
  expect(await host.env("HOME")).toBe(home);
  expect(await host.env("XDG_DATA_HOME")).toBe("/data");
  expect(await host.env("CLAUDE_CONFIG_DIR")).toBe("/claude");
  // Unset and empty are both nothing.
  expect(await host.env("XDG_CONFIG_HOME")).toBeUndefined();
});

test("the platform is the window's, and nothing while there is no window to ask", async () => {
  const host = await hostWith();
  expect(await host.platform()).toBe("linux");
  herdr.platform = "macos";
  expect(await host.platform()).toBe("mac");
  herdr.platform = "windows";
  expect(await host.platform()).toBe("windows");
  herdr.hasWindow = false;
  expect(await host.platform()).toBeUndefined();
});

test("a run answers its status and both streams, and nothing when it could not start", async () => {
  const host = await hostWith();
  expect(await host.run(["sh", "-c", "echo out; echo err >&2; exit 3"])).toEqual({
    exitCode: 3,
    stdout: "out\n",
    stderr: "err\n",
  });
  expect(await host.run(["pwd"], { cwd: scratch })).toMatchObject({ stdout: `${scratch}\n` });
  expect(await host.run(["no-such-program-anywhere"])).toBeUndefined();
});

/** The contract's `openConfig`, which the notes steps read `open.json` with. */
const openConfigOf = async () =>
  (
    (await import("@agents/host/contract.ts")) as {
      openConfig: (host: Host) => Promise<{ text: string | undefined; platform: string }>;
    }
  ).openConfig;

test("open.json is read under XDG_CONFIG_HOME, else under the home's .config", async () => {
  const openConfig = await openConfigOf();
  const xdg = join(scratch, "xdg");
  mkdirSync(join(xdg, "agents"), { recursive: true });
  writeFileSync(join(xdg, "agents", "open.json"), '{"apps":"xdg"}');
  mkdirSync(join(home, ".config", "agents"), { recursive: true });
  writeFileSync(join(home, ".config", "agents", "open.json"), '{"apps":"home"}');

  expect(await openConfig(await hostWith({ XDG_CONFIG_HOME: xdg }))).toEqual({
    text: '{"apps":"xdg"}',
    platform: "linux",
  });
  herdr.platform = "macos";
  expect(await openConfig(await hostWith())).toEqual({ text: '{"apps":"home"}', platform: "mac" });
  // None where it is looked for: no text, and no error.
  rmSync(join(home, ".config"), { recursive: true });
  expect(await openConfig(await hostWith())).toEqual({ text: undefined, platform: "mac" });
});

type Note = { name: string; file: string };
type Group = { label: string; notes: Note[] };
type Gather = {
  ensureAt(host: Host, cwd: string, stores: string | undefined): Promise<{ state: string }>;
  loadGroups(host: Host, e: unknown): Promise<Group[]>;
  shelfOf(host: Host, e: unknown): Promise<string | undefined>;
  readBody(host: Host, note: Note): Promise<{ text?: string; problem?: string }>;
};

test("the notes steps run over this host: a repository is linked, its note listed and read", async () => {
  const host = await hostWith();
  const { ensureAt, loadGroups, shelfOf, readBody } =
    (await import("@agents/notes/gather.ts")) as unknown as Gather;
  const repo = join(scratch, "repo");
  mkdirSync(repo);
  expect(await host.run(["git", "init", "-q", repo])).toMatchObject({ exitCode: 0 });

  const stores = join(scratch, "stores");
  const ensured = await ensureAt(host, repo, stores);
  expect(ensured.state).toBe("linked");
  const shelf = await shelfOf(host, ensured);
  expect(shelf?.startsWith(`${stores}/`)).toBe(true);

  mkdirSync(join(repo, ".agents", "store", "plans"));
  writeFileSync(join(repo, ".agents", "store", "plans", "retry.md"), "# Retry\n");
  const groups = await loadGroups(host, ensured);
  expect(groups.map((g) => [g.label, g.notes.map((n) => n.name)])).toEqual([
    ["plans", ["retry.md"]],
  ]);
  const note = groups[0]?.notes[0] as Note;
  expect(note.file).toBe(`${shelf}/plans/retry.md`);
  expect(await readBody(host, note)).toEqual({ text: "# Retry\n" });
  rmSync(note.file);
  expect(await readBody(host, note)).toEqual({ problem: "This note is no longer in the store." });
});
