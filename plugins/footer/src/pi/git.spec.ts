import { afterEach, describe, expect, it, vi } from "vitest";
import type { Ran, Run } from "@agents/status/gather.ts";
import type { Held } from "../lib/checks-watch.ts";
import { createGit, HIT_CHECKS, type GitDeps } from "./git.ts";
import { createState } from "./state.ts";

const CWD = "/work/orders-api";

const statusOutput = (
  branch: string,
  opts: { oid?: string; upstream?: string; ab?: string } = {},
) =>
  [
    `# branch.oid ${opts.oid ?? "1111111111111111111111111111111111111111"}`,
    `# branch.head ${branch}`,
    ...(opts.upstream ? [`# branch.upstream ${opts.upstream}`] : []),
    ...(opts.ab ? [`# branch.ab ${opts.ab}`] : []),
    "",
  ].join("\n");

const ok = (stdout: string): Ran => ({ exitCode: 0, stdout, stderr: "" });
const fail = (stderr = "", exitCode = 1): Ran => ({ exitCode, stdout: "", stderr });

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

type FakeChild = Held & {
  emitData(chunk: string): void;
  emitClose(): void;
  killed: boolean;
  argv: readonly string[];
  cwd: string;
};

const makeChild = (argv: readonly string[], cwd: string): FakeChild => {
  const data: ((chunk: unknown) => void)[] = [];
  const closes: (() => void)[] = [];
  const child: FakeChild = {
    argv,
    cwd,
    killed: false,
    stdout: { on: (_e, fn) => void data.push(fn) },
    stderr: { resume: () => {} },
    on: (event, fn) => {
      if (event === "close") closes.push(fn as () => void);
    },
    kill: () => {
      child.killed = true;
    },
    emitData: (chunk) => data.forEach((fn) => fn(chunk)),
    emitClose: () => closes.forEach((fn) => fn()),
  };
  return child;
};

const emptyFiles = {
  exists: async () => false,
  read: async () => "",
};

const flushMicrotasks = async (turns = 6) => {
  for (let i = 0; i < turns; i++) await Promise.resolve();
};

afterEach(() => {
  vi.useRealTimers();
});

describe("createGit", () => {
  it("stays idle before start(cwd), running no git or gh commands on schedule or startPolling", async () => {
    vi.useFakeTimers();
    const state = createState();
    const run = vi.fn<Run>(async () => ok(""));
    const spawnWatch = vi.fn(() => makeChild([], ""));
    const git = createGit(state, { run, gitFiles: emptyFiles, spawnWatch });

    git.schedule(0);
    git.startPolling();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(run).not.toHaveBeenCalled();
    expect(spawnWatch).not.toHaveBeenCalled();
    expect(git.view("full")).toBeNull();
  });

  it("deduplicates gh pr view lookups for an unchanged branch and upstream", async () => {
    vi.useFakeTimers();
    const state = createState();
    state.tui = { requestRender: vi.fn() };
    const status = statusOutput("feature/a", { upstream: "origin/feature/a", ab: "+0 -0" });
    const prCalls: string[][] = [];
    const run: Run = async (argv) => {
      if (argv[0] === "git" && argv.includes("rev-parse")) return ok(`${CWD}/.git\n`);
      if (argv[0] === "git") return ok(status);
      if (argv[0] === "gh") {
        prCalls.push(argv);
        return ok(
          JSON.stringify({ url: "https://github.com/acme/repo/pull/7", number: 7, state: "OPEN" }),
        );
      }
      return fail();
    };
    const git = createGit(state, {
      run,
      gitFiles: emptyFiles,
      spawnWatch: (argv, cwd) => makeChild(argv, cwd),
    });

    git.start(CWD);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(prCalls).toHaveLength(1);
    expect(git.view("full")?.text).toContain("\uf407");

    // Subsequent refreshes on the same branch & upstream do not re-query gh.
    git.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(prCalls).toHaveLength(1);

    // markPrDirty forces a fresh lookup on the next refresh.
    git.markPrDirty();
    git.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(prCalls).toHaveLength(2);
    git.dispose();
  });

  it("drops a stale PR answer when the branch moves while gh pr view is in flight", async () => {
    vi.useFakeTimers();
    const state = createState();
    state.tui = { requestRender: vi.fn() };
    let branch = "feature/old";
    const oldPrGate = deferred<Ran>();
    let ghCount = 0;
    const run: Run = async (argv) => {
      if (argv[0] === "git" && argv.includes("rev-parse")) return ok(`${CWD}/.git\n`);
      if (argv[0] === "git")
        return ok(statusOutput(branch, { upstream: `origin/${branch}`, ab: "+0 -0" }));
      if (argv[0] === "gh") {
        ghCount++;
        if (ghCount === 1) return oldPrGate.promise;
        return fail("no pull requests found for branch");
      }
      return fail();
    };
    const git = createGit(state, {
      run,
      gitFiles: emptyFiles,
      spawnWatch: (argv, cwd) => makeChild(argv, cwd),
    });

    git.start(CWD);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(ghCount).toBe(1);

    // Move branch before the first gh call finishes.
    branch = "feature/new";
    git.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();

    // Now resolve the stale PR lookup from feature/old.
    oldPrGate.resolve(
      ok(JSON.stringify({ url: "https://github.com/acme/repo/pull/9", number: 9, state: "OPEN" })),
    );
    await flushMicrotasks(12);

    const view = git.view("full");
    expect(view?.text).toContain("feature/new");
    expect(view?.text).not.toContain("\uf407");
    git.dispose();
  });

  it("retains git state and PR across silent git failures, and clears everything on none", async () => {
    vi.useFakeTimers();
    const state = createState();
    const render = vi.fn();
    state.tui = { requestRender: render };
    const children: FakeChild[] = [];
    let mode: "repo" | "silent" | "none" = "repo";
    const run: Run = async (argv) => {
      if (argv[0] === "git" && argv.includes("rev-parse")) {
        if (mode === "none") return fail("not a git repository", 128);
        return ok(`${CWD}/.git\n`);
      }
      if (argv[0] === "git") {
        if (mode === "silent") return undefined;
        if (mode === "none") return fail("not a git repository", 128);
        return ok(statusOutput("feature/keep", { upstream: "origin/feature/keep", ab: "+0 -0" }));
      }
      if (argv[0] === "gh")
        return ok(
          JSON.stringify({ url: "https://github.com/acme/repo/pull/3", number: 3, state: "OPEN" }),
        );
      return fail();
    };
    const git = createGit(state, {
      run,
      gitFiles: emptyFiles,
      spawnWatch: (argv, cwd) => {
        const child = makeChild(argv, cwd);
        children.push(child);
        return child;
      },
    });

    git.start(CWD);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(git.view("full")?.text).toContain("feature/keep");
    expect(git.view("full")?.text).toContain("\uf407");

    // Silent timeout keeps previous branch & PR untouched.
    mode = "silent";
    git.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(git.view("full")?.text).toContain("feature/keep");
    expect(git.view("full")?.text).toContain("\uf407");

    // Transition to non-repository clears state, PR, and closes watch.
    mode = "none";
    const rendersBefore = render.mock.calls.length;
    git.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(git.view("full")).toBeNull();
    expect(children[0]?.killed).toBe(true);
    expect(render.mock.calls.length).toBeGreaterThan(rendersBefore);
    git.dispose();
  });

  it("coalesces overlapping refreshes into a single follow-up run", async () => {
    vi.useFakeTimers();
    const state = createState();
    state.tui = { requestRender: vi.fn() };
    const gate = deferred<Ran>();
    let statusCalls = 0;
    const run: Run = async (argv) => {
      if (argv[0] === "git" && argv.includes("rev-parse")) return ok(`${CWD}/.git\n`);
      if (argv[0] === "git") {
        statusCalls++;
        if (statusCalls === 1) return gate.promise;
        return ok(statusOutput("feature/after"));
      }
      return fail("no pull requests found for branch");
    };
    const git = createGit(state, {
      run,
      gitFiles: emptyFiles,
      spawnWatch: (argv, cwd) => makeChild(argv, cwd),
    });

    git.start(CWD);
    await vi.advanceTimersByTimeAsync(0);
    expect(statusCalls).toBe(1);

    // Schedule multiple refreshes while the first is still running.
    git.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    git.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(statusCalls).toBe(1);

    gate.resolve(ok(statusOutput("feature/first")));
    await flushMicrotasks();
    // Follow-up fires after the 50ms coalesced delay.
    await vi.advanceTimersByTimeAsync(50);
    await flushMicrotasks();
    expect(statusCalls).toBe(2);
    expect(git.view("full")?.text).toContain("feature/after");
    git.dispose();
  });

  it("does not re-arm timers, update state, or spawn watch children after dispose()", async () => {
    vi.useFakeTimers();
    const state = createState();
    const render = vi.fn();
    state.tui = { requestRender: render };
    const gitGate = deferred<Ran>();
    const spawnWatch = vi.fn((argv: readonly string[], cwd: string) => makeChild(argv, cwd));
    let gitCalls = 0;
    const run: Run = async (argv) => {
      if (argv[0] === "git" && argv.includes("rev-parse")) return ok(`${CWD}/.git\n`);
      if (argv[0] === "git") {
        gitCalls++;
        return gitGate.promise;
      }
      return fail();
    };
    const git = createGit(state, { run, gitFiles: emptyFiles, spawnWatch });

    git.start(CWD);
    git.startPolling();
    await vi.advanceTimersByTimeAsync(0);
    expect(gitCalls).toBe(1);

    // Queue another refresh while in flight, then dispose before the first resolves.
    git.schedule(0);
    await vi.advanceTimersByTimeAsync(0);
    git.dispose();

    // Resolving the in-flight git call must not spawn a watch, update view, or re-arm scheduleGit(50).
    gitGate.resolve(ok(statusOutput("feature/leaked", { upstream: "origin/feature/leaked" })));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(gitCalls).toBe(1);
    expect(spawnWatch).not.toHaveBeenCalled();
    expect(git.view("full")).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });

  it("opens safe https check URLs and refuses unsafe URLs in openChecks()", async () => {
    vi.useFakeTimers();
    const state = createState();
    state.tui = { requestRender: vi.fn() };
    const children: FakeChild[] = [];
    const opened: (readonly string[])[] = [];
    const run: Run = async (argv) => {
      if (argv[0] === "git" && argv.includes("rev-parse")) return ok(`${CWD}/.git\n`);
      if (argv[0] === "git")
        return ok(statusOutput("feature/ci", { upstream: "origin/feature/ci", ab: "+0 -0" }));
      if (argv[0] === "gh")
        return ok(
          JSON.stringify({ url: "https://github.com/acme/repo/pull/7", number: 7, state: "OPEN" }),
        );
      return fail();
    };
    const deps: Partial<GitDeps> = {
      run,
      platform: async () => "linux",
      gitFiles: emptyFiles,
      spawnWatch: (argv, cwd) => {
        const child = makeChild(argv, cwd);
        children.push(child);
        return child;
      },
      openDetached: (argv) => opened.push(argv),
    };
    const git = createGit(state, deps);

    git.start(CWD);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    const watchChild = children[0]!;

    // Failing check with safe https URL opens that check's URL.
    watchChild.emitData("lint\tfail\t2s\thttps://github.com/acme/repo/runs/42\n");
    expect(git.view("full")?.spans?.some((s) => s.hit === HIT_CHECKS)).toBe(true);
    await git.openChecks();
    expect(opened.at(-1)?.at(-1)).toBe("https://github.com/acme/repo/runs/42");

    // Passing checks open the PR checks page.
    watchChild.emitData("lint\tpass\t2s\thttps://github.com/acme/repo/runs/42\n");
    await git.openChecks();
    expect(opened.at(-1)?.at(-1)).toBe("https://github.com/acme/repo/pull/7/checks");
    git.dispose();

    // Unsafe failing check URLs (http, bidi override, zero-width space) are never opened.
    for (const unsafeUrl of [
      "http://evil.invalid/run",
      "https://evil.invalid/\u202eexe.gnp",
      "https://evil.invalid/\u200brun",
    ]) {
      const unsafeOpened: (readonly string[])[] = [];
      const unsafeChildren: FakeChild[] = [];
      const unsafeGit = createGit(state, {
        ...deps,
        spawnWatch: (argv, cwd) => {
          const child = makeChild(argv, cwd);
          unsafeChildren.push(child);
          return child;
        },
        openDetached: (argv) => unsafeOpened.push(argv),
      });
      unsafeGit.start(CWD);
      await vi.advanceTimersByTimeAsync(0);
      await flushMicrotasks();
      unsafeChildren[0]!.emitData(`lint\tfail\t2s\t${unsafeUrl}\n`);
      expect(unsafeGit.view("full")?.spans?.some((s) => s.hit === HIT_CHECKS)).toBe(false);
      await unsafeGit.openChecks();
      expect(unsafeOpened).toEqual([]);
      unsafeGit.dispose();
    }
  });
});
