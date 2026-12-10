/**
 * The shared `wt new` helper: the fake `run` proves the path parsing, the guards and the failure
 * text; a scratch repository with the real `wt` proves the branch check (skipped, visibly, where
 * `wt` is not installed). Git reads no config and `WT_WORKTREE_ROOT` is a temporary folder.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { leadingDash, newWorktree, printedPath, type Run } from "./wt.ts";

const hasWt = spawnSync("wt", ["--help"], { stdio: "ignore" }).status === 0;

const ok = (stdout: string, stderr = "") => ({ exitCode: 0, stdout, stderr });

/** A `run` that answers each call in turn and remembers the calls. */
function fake(...answers: Array<ReturnType<typeof ok> | undefined>) {
  const calls: Array<{ argv: string[]; cwd?: string; timeoutMs?: number }> = [];
  const run: Run = async (argv, init) => {
    calls.push({ argv, ...init });
    return answers.shift();
  };
  return { run, calls };
}

describe("printedPath", () => {
  test("is the last line, absolute", () => {
    expect(printedPath("noise\n/w/r/alpha\n")).toBe("/w/r/alpha");
    expect(printedPath("  /w/r/alpha  ")).toBe("/w/r/alpha");
  });
  test("is nothing for an empty or relative last line", () => {
    expect(printedPath("")).toBeUndefined();
    expect(printedPath("/w/r/alpha\nrelative")).toBeUndefined();
  });
});

describe("leadingDash", () => {
  test("names the name or base that starts with -", () => {
    expect(leadingDash("--help")).toBe('The worktree name can\'t start with "-": --help');
    expect(leadingDash("ok", "-x")).toBe('The worktree base can\'t start with "-": -x');
  });
  test("lets names with / and spaces through", () => {
    expect(leadingDash("feat/a b", "main")).toBeUndefined();
  });
});

describe("newWorktree with a fake run", () => {
  test("runs wt new with the name and base, 120 s, then asks the branch in the folder", async () => {
    const { run, calls } = fake(ok("/w/r/alpha\n"), ok("alpha\n"));
    expect(await newWorktree(run, { name: "alpha", base: "abc", cwd: "/repo" })).toEqual({
      path: "/w/r/alpha",
    });
    expect(calls).toEqual([
      { argv: ["wt", "new", "alpha", "abc"], cwd: "/repo", timeoutMs: 120_000 },
      { argv: ["git", "symbolic-ref", "--short", "HEAD"], cwd: "/w/r/alpha", timeoutMs: 120_000 },
    ]);
  });

  test("a name the folder holds on another branch is a mismatch naming it", async () => {
    const { run } = fake(ok("/w/r/alpha"), ok("other\n"));
    expect(await newWorktree(run, { name: "alpha" })).toEqual({
      mismatch: { path: "/w/r/alpha", branch: "other" },
    });
  });

  test("a folder with no branch is a mismatch with no branch", async () => {
    const { run } = fake(ok("/w/r/alpha"), {
      exitCode: 128,
      stdout: "",
      stderr: "fatal: ref HEAD is not a symbolic ref",
    });
    expect(await newWorktree(run, { name: "alpha" })).toEqual({
      mismatch: { path: "/w/r/alpha", branch: undefined },
    });
  });

  test("wt's refusal is the failure, with its text and exit code", async () => {
    const { run, calls } = fake({ exitCode: 1, stdout: "", stderr: "wt: nope\n" });
    expect(await newWorktree(run, { name: "alpha" })).toEqual({
      failed: { stderr: "wt: nope", exitCode: 1 },
    });
    expect(calls).toHaveLength(1);
  });

  test("a wt that could not run, or printed no absolute path, is a failure", async () => {
    expect(await newWorktree(fake(undefined).run, { name: "a" })).toMatchObject({ failed: {} });
    expect(await newWorktree(fake(ok("relative\n")).run, { name: "a" })).toMatchObject({
      failed: { stderr: expect.stringContaining("absolute") },
    });
  });
});

// The real `wt`, in a scratch repository.
const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "wt-lib-")));
  made.push(dir);
  mkdirSync(join(dir, "home"));
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    HOME: join(dir, "home"),
    XDG_CONFIG_HOME: join(dir, "home", ".config"),
    WT_WORKTREE_ROOT: join(dir, "worktrees"),
  };
  const repo = join(dir, "repo");
  mkdirSync(repo);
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
  const run: Run = async (argv, init) => {
    const ran = spawnSync(argv[0]!, argv.slice(1), { cwd: init?.cwd, env, encoding: "utf8" });
    return ran.error
      ? undefined
      : { exitCode: ran.status ?? -1, stdout: ran.stdout, stderr: ran.stderr };
  };
  return { repo, run, sh };
}

describe.skipIf(!hasWt)("newWorktree with the real wt", () => {
  test("a fresh name enters", async () => {
    const { repo, run } = scratch();
    const made = await newWorktree(run, { name: "alpha", cwd: repo });
    expect(made).toMatchObject({ path: expect.stringMatching(/\/alpha$/) });
  });

  test("an open name enters", async () => {
    const { repo, run } = scratch();
    const first = await newWorktree(run, { name: "alpha", cwd: repo });
    expect(await newWorktree(run, { name: "alpha", cwd: repo })).toEqual(first);
    expect(first).toHaveProperty("path");
  });

  test("a name with a slash enters: the folder is feat-x, the branch feat/x", async () => {
    const { repo, run } = scratch();
    const made = await newWorktree(run, { name: "feat/x", cwd: repo });
    expect(made).toMatchObject({ path: expect.stringMatching(/\/feat-x$/) });
  });

  test("an open worktree switched to another branch is a mismatch naming it", async () => {
    const { repo, run, sh } = scratch();
    const first = await newWorktree(run, { name: "alpha", cwd: repo });
    const path = "path" in first ? first.path : "";
    sh(path, "git", "switch", "-q", "-c", "other");
    expect(await newWorktree(run, { name: "alpha", cwd: repo })).toEqual({
      mismatch: { path, branch: "other" },
    });
  });

  test("a detached one is a mismatch with no branch", async () => {
    const { repo, run, sh } = scratch();
    const first = await newWorktree(run, { name: "alpha", cwd: repo });
    const path = "path" in first ? first.path : "";
    sh(path, "git", "switch", "-q", "--detach");
    expect(await newWorktree(run, { name: "alpha", cwd: repo })).toEqual({
      mismatch: { path, branch: undefined },
    });
  });
});
