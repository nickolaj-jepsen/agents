import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { DETACH } from "@agents/launch/apps.ts";
import { checksOpener, createChecksWatch, type Held } from "./checks-watch.ts";

/** A stand-in for `gh pr checks --watch`: what it was started with, and what it was told. */
const fake = () => {
  const started: { argv: readonly string[]; cwd: string; child: Fake }[] = [];
  class Fake extends EventEmitter {
    stdout = new EventEmitter() as unknown as NonNullable<Held["stdout"]>;
    stderr = { resume: () => undefined };
    killed = 0;
    kill() {
      this.killed++;
      this.emit("close");
    }
  }
  const start = (argv: readonly string[], cwd: string) => {
    const child = new Fake();
    started.push({ argv, cwd, child });
    return child as unknown as Held;
  };
  return { started, start };
};

const git = (branch: string | null, pushed: string | null = null) =>
  ({ kind: "git", branch, pushed }) as const;
const table = "build\tpending\t1s\thttps://x.invalid/1\nlint\tpass\t1s\thttps://x.invalid/2\n";
const say = (child: unknown, text: string) =>
  (child as { stdout: EventEmitter }).stdout.emit("data", text);

describe("createChecksWatch", () => {
  it("ends the child it holds when disposed, and starts none after", () => {
    const { started, start } = fake();
    const watch = createChecksWatch({ changed: () => {}, start });
    watch.feed(git("main"), "/work");
    expect(started).toHaveLength(1);
    watch.dispose();
    expect((started[0]!.child as unknown as { killed: number }).killed).toBe(1);
    expect(watch.running).toBe(false);
  });

  it("starts the one child in the checkout, and counts what it prints", () => {
    const { started, start } = fake();
    let changes = 0;
    const watch = createChecksWatch({ changed: () => changes++, start });
    watch.feed(git("main"), "/work");
    expect(started.map((s) => [s.argv, s.cwd])).toEqual([
      [["gh", "pr", "checks", "--watch"], "/work"],
    ]);
    say(started[0]!.child, table.slice(0, 20));
    expect(watch.checks).toBeUndefined();
    say(started[0]!.child, table.slice(20));
    expect(watch.checks).toMatchObject({ total: 2, done: 1 });
    expect(changes).toBe(1);
  });

  it("closes the child before a branch change starts one, and the old one's late output is dropped", () => {
    const { started, start } = fake();
    const watch = createChecksWatch({ changed: () => {}, start });
    watch.feed(git("main"), "/work");
    watch.feed(git("main"), "/work");
    expect(started).toHaveLength(1);
    watch.feed(git("other"), "/work");
    expect(started).toHaveLength(2);
    expect((started[0]!.child as unknown as { killed: number }).killed).toBe(1);
    say(started[0]!.child, table);
    expect(watch.checks).toBeUndefined();
    expect(watch.running).toBe(true);
  });

  it("does not start again after a gh that fails at once", () => {
    const { started, start } = fake();
    const watch = createChecksWatch({ changed: () => {}, start });
    for (let i = 0; i < 10; i++) {
      watch.feed(git("main"), "/work");
      started.at(-1)!.child.emit("error", new Error("ENOENT"));
    }
    expect(started).toHaveLength(1);
    expect(watch.checks).toBeUndefined();
  });
});

describe("checksOpener", () => {
  const pr = { url: "https://github.com/acme/api/pull/7" };
  it("opens the first failing check, detached, the address one argument", () => {
    const checks = { total: 2, done: 2, failed: 1, url: "https://x.invalid/run/9" };
    expect(checksOpener(checks, pr, "linux")).toEqual([...DETACH, "xdg-open", checks.url]);
  });
  it("opens the pull request's checks page for passing checks", () => {
    const checks = { total: 1, done: 1, failed: 0 };
    expect(checksOpener(checks, pr, "darwin")).toEqual([
      ...DETACH,
      "open",
      "https://github.com/acme/api/pull/7/checks",
    ]);
  });
  it.each(["http://x.invalid/a", "https://x.invalid/‮abc", "https://x.invalid/​a"])(
    "opens nothing for a refused address %s",
    (url) => {
      expect(checksOpener({ total: 1, done: 1, failed: 1, url }, null, "linux")).toBeUndefined();
    },
  );
});
