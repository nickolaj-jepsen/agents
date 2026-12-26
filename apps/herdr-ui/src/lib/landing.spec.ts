import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { landingChip, landingOf, tipsOf } from "../mods/nested-spaces/landing.js";

// Real git in a scratch repository, away from the user's config and hooks.
const env = {
  PATH: process.env.PATH,
  HOME: "/nonexistent",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};
let repo: string;
let asked: string[];
const sh = (...args: string[]) => execFileSync("git", args, { cwd: repo, env, stdio: "pipe" });
const git = (args: string[]) => {
  asked.push(args[0] ?? "");
  return new Promise<{ code: number; stdout: string; stderr: string }>((done) =>
    execFile("git", args, { cwd: repo, env, encoding: "utf8" }, (e, stdout, stderr) =>
      done({ code: e ? 1 : 0, stdout, stderr }),
    ),
  );
};
const commit = (file: string, text = file) => {
  writeFileSync(join(repo, file), `${text}\n`);
  sh("add", file);
  sh("commit", "-qm", `add ${file}`);
};
const count = async () => (await landingOf(git, undefined))?.count;

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "landing-"));
  asked = [];
  sh("init", "-q", "-b", "main");
  commit("base");
  sh("switch", "-qc", "work");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

test("the default branch and a detached HEAD have no landing", async () => {
  sh("switch", "-q", "main");
  expect(await landingOf(git, undefined)).toBe(null);
  sh("switch", "-q", "--detach");
  expect(await landingOf(git, undefined)).toBe(null);
});

test("a new branch is not landed, though all it holds is in main", async () => {
  expect(await count()).toBe(null);
  sh("switch", "-q", "main");
  commit("other");
  expect(await count()).toBeUndefined();
  sh("switch", "-q", "work");
  sh("merge", "-q", "--ff-only", "main");
  expect(await count()).toBe(null);
});

test("a fast-forwarded branch is landed, and stays so when main moves on", async () => {
  commit("a");
  expect(await count()).toBe(null);
  sh("branch", "-f", "main", "work");
  expect(await count()).toEqual({ done: 0, total: 0 });
  sh("switch", "-q", "main");
  commit("later");
  sh("switch", "-q", "work");
  expect(await count()).toEqual({ done: 0, total: 0 });
});

test("cherry-picked commits count one by one, until all are in", async () => {
  commit("a");
  commit("b");
  sh("switch", "-q", "main");
  commit("other");
  sh("cherry-pick", "work~1");
  sh("switch", "-q", "work");
  expect(await count()).toEqual({ done: 1, total: 2 });
  sh("switch", "-q", "main");
  sh("cherry-pick", "work");
  sh("switch", "-q", "work");
  expect(await count()).toEqual({ done: 2, total: 2 });
});

test("commits regrouped into one with the same files are landed", async () => {
  commit("a");
  commit("b");
  sh("switch", "-q", "main");
  sh("merge", "-q", "--squash", "work");
  sh("commit", "-qm", "both");
  commit("later");
  sh("switch", "-q", "work");
  expect(await count()).toEqual({ done: 2, total: 2 });
});

test("a merge commit's own changes keep a branch from counting as landed", async () => {
  commit("a");
  sh("switch", "-q", "main");
  commit("other");
  sh("cherry-pick", "work");
  sh("switch", "-q", "work");
  sh("merge", "-q", "--no-commit", "main~1");
  writeFileSync(join(repo, "extra"), "only in the merge\n");
  sh("add", "extra");
  sh("commit", "-qm", "merge");
  expect(await count()).toBe(null);
});

test("commits are compared again only when a branch moved, or git failed a while ago", async () => {
  commit("a");
  const first = await landingOf(git, undefined);
  asked = [];
  expect(await landingOf(git, first)).toBe(first);
  expect(asked).toEqual(["for-each-ref"]);
  sh("branch", "-f", "main", "work");
  expect((await landingOf(git, first))?.count).toEqual({ done: 0, total: 0 });

  const broken = (args: string[]) =>
    args[0] === "cherry" ? Promise.reject(new Error("timed out")) : git(args);
  commit("b");
  const failed = await landingOf(broken, undefined, 1000);
  expect(failed).toMatchObject({ count: null, failedAt: 1000 });
  expect(await landingOf(git, failed, 2000)).toBe(failed);
  expect(await landingOf(git, failed, 1000000)).toMatchObject({ failedAt: null });
});

test("a look git could not answer keeps the last landing", async () => {
  const last = { key: "k", branch: "work", into: "main", count: null, failedAt: null };
  const away = async () => ({ code: 255, stdout: "", stderr: "" });
  expect(await landingOf(away, last)).toBe(last);
});

test("the default branch is the one origin/HEAD names, else main, else master", () => {
  const own = "* 1 t1 refs/heads/work ";
  const main = "  2 t2 refs/heads/main ";
  const master = "  3 t3 refs/heads/master ";
  const develop = "  4 t4 refs/heads/develop ";
  const head = "  4 t4 refs/remotes/origin/HEAD refs/remotes/origin/develop";
  const into = (...lines: string[]) => tipsOf(`${lines.join("\n")}\n`)?.into;
  expect(into(own, main, master, develop, head)).toBe("develop");
  expect(into(own, main, master)).toBe("main");
  expect(into(own, master)).toBe("master");
  expect(into(own, main, head)).toBeUndefined();
});

test("the chip says how much landed, and what did not", () => {
  const at = (done: number, total: number) => ({
    branch: "work",
    into: "main",
    count: { done, total },
  });
  const clean = { branch: "work", dirty: false };
  expect(landingChip(at(0, 0), clean)).toEqual({
    text: "landed",
    whole: true,
    tip: "All of its commits are in main",
  });
  expect(landingChip(at(2, 4), clean)).toEqual({
    text: "2/4 landed",
    whole: false,
    tip: "2 of its 4 commits are in main, 2 are not",
  });
  expect(landingChip(at(3, 3), { ...clean, dirty: true })).toEqual({
    text: "landed",
    whole: false,
    tip: "All of its commits are in main\nIts uncommitted changes are not",
  });
  expect(landingChip(at(3, 3), { ...clean, branch: "next" })).toBe(null);
  expect(landingChip({ ...at(0, 0), count: null }, clean)).toBe(null);
  expect(landingChip(null, clean)).toBe(null);
  expect(landingChip(undefined, null)).toBe(null);
});
