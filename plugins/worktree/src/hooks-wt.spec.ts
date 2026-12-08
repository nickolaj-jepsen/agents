/**
 * The Claude hooks against the real `wt` and real git, in a throwaway repository whose worktrees
 * live in the run's own folder. Skipped where `wt` is not installed (it ships with the system
 * config, not with this flake). Nothing of the person's git or worktrees is reachable: git reads no
 * config, and `WT_WORKTREE_ROOT` is a temporary folder.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EngineInterface } from "claude-code";
import { afterEach, describe, expect, test } from "vitest";
import { register } from "./claude.ts";
import { WT } from "./e2e/wt.ts";

const hasWt = spawnSync("wt", ["--help"], { stdio: "ignore" }).status === 0;

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** `wt` as the scenarios have it: a folder with the stand-in first on PATH. */
function standIn() {
  const bin = realpathSync(mkdtempSync(join(tmpdir(), "wt-bin-")));
  made.push(bin);
  writeFileSync(join(bin, "wt"), WT, { mode: 0o755 });
  return bin;
}

function fixtureOn(bin?: string) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "wt-spec-")));
  made.push(dir);
  const env = {
    ...process.env,
    ...(bin ? { PATH: `${bin}:${process.env.PATH}` } : {}),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    // No user-level config of `wt` or git leaks in.
    HOME: join(dir, "home"),
    XDG_CONFIG_HOME: join(dir, "home", ".config"),
    WT_WORKTREE_ROOT: join(dir, "worktrees"),
  };
  const repo = join(dir, "repo");
  mkdirSync(repo);
  mkdirSync(join(dir, "home"));
  const sh = (cwd: string, ...argv: string[]) =>
    execFileSync(argv[0]!, argv.slice(1), { cwd, env, encoding: "utf8", stdio: "pipe" });
  sh(repo, "git", "init", "-q", "-b", "main");
  for (const [k, v] of [
    ["user.email", "spec@example.invalid"],
    ["user.name", "Spec"],
    ["commit.gpgsign", "false"],
    ["core.hooksPath", "/dev/null"],
  ] as const)
    sh(repo, "git", "config", k, v);
  writeFileSync(join(repo, "a"), "a\n");
  sh(repo, "git", "add", "a");
  sh(repo, "git", "commit", "-q", "-m", "init");

  const hooks: Record<string, (...args: any[]) => any> = {};
  /** The plugin's store: one per fixture, as one per person. */
  const kept = new Map<string, unknown>();
  register(
    ((name: string, fn: (...args: any[]) => any) => {
      hooks[name] = fn;
    }) as never,
    {} as never,
  );
  const $ = {
    fs: { stat: async (path: string) => ({ realPath: realpathSync(path) }) },
    store: {
      get: async (key: string) => kept.get(key),
      set: async (key: string, value: unknown) => void kept.set(key, value),
      delete: async (key: string) => void kept.delete(key),
    },
    process: {
      run: async (argv: string[], init: { cwd?: string } = {}) => {
        const ran = spawnSync(argv[0]!, argv.slice(1), {
          cwd: init.cwd ?? dir,
          env,
          encoding: "utf8",
        });
        if (ran.error) throw ran.error;
        return { exitCode: ran.status ?? 1, stdout: ran.stdout, stderr: ran.stderr };
      },
    },
  } as unknown as EngineInterface;
  const NEXT = { next: true };
  const next = () => NEXT;
  return {
    repo,
    env,
    root: join(dir, "worktrees"),
    sh,
    NEXT,
    kept,
    isolate: (name: string, from = repo, base: "fresh" | "head" = "fresh") =>
      hooks["vcs.isolate"]!($, { name, from, for: "session", base }, next) as Promise<{
        path: string;
      }>,
    // Claude's own list beneath the hook: the primary checkout, which `wt list` has no row for.
    list: () =>
      hooks["vcs.list"]!($, { path: repo }, () => [{ path: repo, vcs: "git" }]) as Promise<
        { path: string }[]
      >,
    status: (name: string, path: string) =>
      hooks["vcs.status"]!($, { path, name, vcs: "git" }, next) as Promise<Record<string, unknown>>,
    release: (name: string, path: string, isDiscard: boolean) =>
      hooks["vcs.release"]!(
        { ...$ },
        { path, name, vcs: "git", isDiscard, reason: "spec" },
        next,
      ) as Promise<Record<string, unknown>>,
    branches: () =>
      sh(repo, "git", "branch", "--format=%(refname:short)").trim().split("\n").filter(Boolean),
  };
}

describe.each([
  ["the real wt", hasWt, () => undefined],
  ["the scenarios' stand-in for wt", true, standIn],
])("the hooks against %s", (_name, available, bin) => {
  const fixture = (): ReturnType<typeof fixtureOn> => fixtureOn(bin());
  const run = (name: string, fn: () => Promise<void> | void) => test.skipIf(!available)(name, fn);
  run("an isolate and a release at once leave no branch and no folder", async () => {
    const f = fixture();
    const made = await f.isolate("feat/x");
    expect(existsSync(made.path)).toBe(true);
    expect((await f.list()).map((c) => c.path)).toEqual([f.repo, made.path]);
    // A fresh copy reads clean, which is what lets the engine ask for its release.
    expect(await f.status("feat/x", made.path)).toEqual({ changes: [], unpublished: 0 });
    expect(await f.release("feat/x", made.path, false)).toEqual({ isReleased: true });
    expect(existsSync(made.path)).toBe(false);
    expect(f.branches()).toEqual(["main"]);
    expect((await f.list()).map((c) => c.path)).toEqual([f.repo]);
    // Gone, it is no copy of `wt`'s to answer for.
    expect(await f.status("feat/x", made.path)).toBe(f.NEXT);
    // A copy already gone is released again without an error.
    expect(await f.release("feat/x", made.path, false)).toEqual({ isReleased: true });
  });

  run(
    "a copy with changes is kept unless discarded; a discard keeps them on the branch",
    async () => {
      const f = fixture();
      const made = await f.isolate("work");
      writeFileSync(join(made.path, "new.txt"), "unsaved\n");
      expect(await f.status("work", made.path)).toEqual({
        changes: [{ path: "new.txt", state: "untracked" }],
        unpublished: 0,
      });
      expect(await f.release("work", made.path, false)).toHaveProperty("kept");
      expect(existsSync(join(made.path, "new.txt"))).toBe(true);
      expect(await f.release("work", made.path, true)).toMatchObject({
        isReleased: true,
        note: "wt new work brings its changes back",
      });
      expect(existsSync(made.path)).toBe(false);
      expect(f.branches()).toContain("work");
      // The note's way back works: the wip commit is undone into changes.
      const again = await f.isolate("work");
      expect(existsSync(join(again.path, "new.txt"))).toBe(true);
    },
  );

  run("a copy with an unlanded commit is kept unless discarded", async () => {
    const f = fixture();
    const made = await f.isolate("ahead");
    writeFileSync(join(made.path, "b"), "b\n");
    f.sh(made.path, "git", "add", "b");
    f.sh(made.path, "git", "commit", "-q", "-m", "unlanded");
    expect(await f.status("ahead", made.path)).toEqual({ changes: [], unpublished: 1 });
    expect(await f.release("ahead", made.path, false)).toHaveProperty("kept");
    expect(existsSync(made.path)).toBe(true);
    expect(await f.release("ahead", made.path, true)).toHaveProperty("isReleased", true);
    expect(f.branches()).toContain("ahead");
  });

  /** A feature branch with a commit of its own, open in a worktree of `wt`'s, and its tip. */
  const onFeature = (f: ReturnType<typeof fixtureOn>) => {
    const feature = f.sh(f.repo, "wt", "new", "feature").trim().split("\n").at(-1)!;
    writeFileSync(join(feature, "f"), "f\n");
    f.sh(feature, "git", "add", "f");
    f.sh(feature, "git", "commit", "-q", "-m", "feature");
    return { feature, tip: f.sh(feature, "git", "rev-parse", "HEAD").trim() };
  };

  run(
    "a copy from a feature branch's HEAD, released at once, leaves no folder and no branch",
    async () => {
      const f = fixture();
      const { feature, tip } = onFeature(f);
      const made = await f.isolate("sub", feature, "head");
      expect(f.sh(made.path, "git", "rev-parse", "HEAD").trim()).toBe(tip);
      // `wt` counts the feature branch's commit as the copy's own; the copy holds nothing.
      expect(await f.status("sub", made.path)).toEqual({ changes: [], unpublished: 0 });
      expect(await f.release("sub", made.path, false)).toEqual({ isReleased: true });
      expect(existsSync(made.path)).toBe(false);
      expect(f.branches()).toEqual(["feature", "main"]);
      expect(f.sh(f.repo, "git", "rev-parse", "refs/heads/feature").trim()).toBe(tip);
      expect(existsSync(join(feature, "f"))).toBe(true);
      expect([...f.kept.keys()]).toEqual([]);
    },
  );

  run("a copy from a feature branch's HEAD whose commit was reset away is kept", async () => {
    const f = fixture();
    const { feature, tip } = onFeature(f);
    const made = await f.isolate("sub", feature, "head");
    writeFileSync(join(made.path, "s"), "s\n");
    f.sh(made.path, "git", "add", "s");
    f.sh(made.path, "git", "commit", "-q", "-m", "own");
    f.sh(made.path, "git", "reset", "-q", "--hard", tip);
    // Not clean where a release would keep it: the reflog is the commit's only way back.
    expect(await f.status("sub", made.path)).toEqual({ changes: [], unpublished: 1 });
    expect(await f.release("sub", made.path, false)).toHaveProperty("kept");
    expect(existsSync(made.path)).toBe(true);
    expect(f.branches()).toContain("sub");
  });

  run("a copy from a feature branch's HEAD with a commit of its own is kept", async () => {
    const f = fixture();
    const { feature } = onFeature(f);
    const made = await f.isolate("sub", feature, "head");
    writeFileSync(join(made.path, "s"), "s\n");
    f.sh(made.path, "git", "add", "s");
    f.sh(made.path, "git", "commit", "-q", "-m", "own");
    const own = f.sh(made.path, "git", "rev-parse", "HEAD").trim();
    expect(await f.release("sub", made.path, false)).toHaveProperty("kept");
    expect(existsSync(join(made.path, "s"))).toBe(true);
    // Discarded, its commit stays on its branch.
    expect(await f.release("sub", made.path, true)).toHaveProperty("isReleased", true);
    expect(f.sh(f.repo, "git", "rev-parse", "refs/heads/sub").trim()).toBe(own);
  });

  run("a discarded dirty copy, reopened with `wt new`, has its file back as a change", async () => {
    const f = fixture();
    const made = await f.isolate("back");
    writeFileSync(join(made.path, "new.txt"), "unsaved\n");
    expect(await f.release("back", made.path, true)).toHaveProperty("isReleased", true);
    const closed = JSON.parse(f.sh(f.repo, "wt", "list", "--json")) as {
      repos: { worktrees: { branch: string; open: boolean; wip: boolean }[] }[];
    };
    expect(closed.repos[0]!.worktrees.find((w) => w.branch === "back")).toMatchObject({
      open: false,
      wip: true,
    });
    const again = f.sh(f.repo, "wt", "new", "back").trim().split("\n").at(-1)!;
    expect(f.sh(again, "git", "status", "--porcelain").trim()).toBe("?? new.txt");
  });

  // The answer to the plan's question, kept as a spec: D4 drops only a copy with nothing unlanded
  // because `wt drop` itself would delete the branch with its commits (leaving a sha to restore).
  test.skipIf(!available || _name !== "the real wt")(
    "`wt drop` deletes a branch with unlanded commits, printing the sha to restore it",
    () => {
      const f = fixture();
      const made = execFileSync("wt", ["new", "gone"], {
        cwd: f.repo,
        env: f.env,
        encoding: "utf8",
      })
        .trim()
        .split("\n")
        .at(-1)!;
      writeFileSync(join(made, "c"), "c\n");
      f.sh(made, "git", "add", "c");
      f.sh(made, "git", "commit", "-q", "-m", "unlanded");
      const out = spawnSync("wt", ["drop", "--", "gone"], {
        cwd: f.repo,
        env: f.env,
        encoding: "utf8",
      });
      expect(out.status).toBe(0);
      expect(out.stderr + out.stdout).toMatch(/restore with: git branch gone [0-9a-f]{40}/);
      expect(f.branches()).toEqual(["main"]);
    },
  );
});
