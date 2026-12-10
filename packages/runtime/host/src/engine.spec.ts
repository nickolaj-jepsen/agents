/**
 * The engine's adapter over a fake `$`: a map of files whose versions move with each write, and a
 * process table. What the real engine does with them is pinned by the mods' own tests.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ABSENT } from "./contract.ts";
import type { Engine } from "./engine.ts";

type File = { text: string; version: number };

function fakeEngine(o: { run?: Engine["process"]["run"]; env?: Record<string, string> } = {}) {
  const files = new Map<string, File>();
  let next = 1;
  const missing = (path: string) => new Error(`stat ${path} failed: ENOENT`);
  const write = (async (path: string, data: string, options?: { ifVersion: number }) => {
    const now = files.get(path)?.version ?? 0;
    if (options && options.ifVersion !== now) return { isSet: false, version: now };
    files.set(path, { text: data, version: next++ });
    return options ? { isSet: true, version: next - 1 } : undefined;
  }) as Engine["fs"]["write"];
  const remove = (async (path: string, options?: { ifVersion: number }) => {
    const now = files.get(path)?.version ?? 0;
    // An engine that cannot tell "nothing there" from "stale" answers `isDeleted: false` for both.
    if (options && (options.ifVersion !== now || now === 0))
      return { isDeleted: false, version: now };
    if (!files.delete(path)) throw missing(path);
    return options ? { isDeleted: true, version: 0 } : undefined;
  }) as Engine["fs"]["remove"];
  const $: Engine = {
    process: {
      run:
        o.run ??
        (async () => {
          throw new Error("spawn ENOENT");
        }),
    },
    fs: {
      read: async (path) => {
        const file = files.get(path);
        if (!file) throw missing(path);
        return file.text;
      },
      write,
      remove,
      list: async () =>
        [...files.keys()].map((name) => ({ name, kind: "file", size: 1, mtimeMs: 2 })),
      stat: async (path, options) => {
        const file = files.get(path);
        if (!file) throw missing(path);
        return {
          kind: "file",
          size: file.text.length,
          version: file.version,
          ...(options?.resolve ? { realPath: `/real${path}` } : {}),
        };
      },
    },
    env: { get: async (name) => o.env?.[name] },
  };
  return { $, files };
}

/** A fresh module each case: the platform, once answered, is kept for the module's life. */
let engineHost: typeof import("./engine.ts").engineHost;
beforeEach(async () => {
  vi.resetModules();
  ({ engineHost } = await import("./engine.ts"));
});

describe("run", () => {
  it("answers a non-zero exit with its status and both streams", async () => {
    const run = vi.fn(async () => ({ exitCode: 2, stdout: "o", stderr: "e" }));
    const host = engineHost(fakeEngine({ run }).$);
    expect(await host.run(["git", "status"], { cwd: "/r", stdin: "in" })).toEqual({
      exitCode: 2,
      stdout: "o",
      stderr: "e",
    });
    expect(run).toHaveBeenCalledWith(["git", "status"], {
      timeoutMs: 30_000,
      cwd: "/r",
      stdin: "in",
    });
  });
  it("answers nothing for a program that cannot start or runs out of time", async () => {
    // The engine rejects both: it could not start, or it was still running at the timeout.
    const host = engineHost(fakeEngine().$);
    expect(await host.run(["missing"])).toBeUndefined();
    const late = engineHost(
      fakeEngine({
        run: async () => {
          throw new Error("timed out after 100 ms");
        },
      }).$,
    );
    expect(await late.run(["sleep", "5"], { timeoutMs: 100 })).toBeUndefined();
  });
});

describe("files", () => {
  it("stats where a path lands and its version, and nothing for a missing one", async () => {
    const { $, files } = fakeEngine();
    files.set("/a.md", { text: "abc", version: 7 });
    const host = engineHost($);
    expect(await host.stat("/a.md")).toEqual({
      kind: "file",
      size: 3,
      realPath: "/real/a.md",
      version: "7",
    });
    expect(await host.stat("/missing")).toBeUndefined();
  });
  it("refuses a write against a version the file no longer stands at", async () => {
    const { $, files } = fakeEngine();
    files.set("/s.md", { text: "aaaa", version: 1 });
    const host = engineHost($);
    const seen = (await host.stat("/s.md"))?.version;
    files.set("/s.md", { text: "bbbb", version: 2 });
    expect(await host.write("/s.md", "mine", { version: seen })).toBe(false);
    expect(files.get("/s.md")?.text).toBe("bbbb");
    expect(await host.write("/s.md", "mine", { version: "2" })).toBe(true);
    expect(files.get("/s.md")?.text).toBe("mine");
    // A version no engine gave is refused, not written over.
    expect(await host.write("/s.md", "x", { version: "sha256:ab" })).toBe(false);
  });
  it("removes what is not there as done, with none or the absent version, and refuses another", async () => {
    const { $, files } = fakeEngine();
    const host = engineHost($);
    expect(await host.remove("/missing.md")).toBe(true);
    expect(await host.remove("/missing.md", { version: ABSENT })).toBe(true);
    expect(await host.remove("/missing.md", { version: "7" })).toBe(false);
    files.set("/here.md", { text: "x", version: 3 });
    expect(await host.remove("/here.md", { version: ABSENT })).toBe(false);
    expect(files.has("/here.md")).toBe(true);
  });
  it("refuses a remove against a stale version", async () => {
    const { $, files } = fakeEngine();
    files.set("/s.md", { text: "aaaa", version: 1 });
    const host = engineHost($);
    files.set("/s.md", { text: "bbbb", version: 2 });
    expect(await host.remove("/s.md", { version: "1" })).toBe(false);
    expect(files.has("/s.md")).toBe(true);
    expect(await host.remove("/s.md", { version: "2" })).toBe(true);
    expect(files.has("/s.md")).toBe(false);
  });
  it("creates with the absent version only while there is none", async () => {
    const { $, files } = fakeEngine();
    const host = engineHost($);
    expect(await host.write("/n.md", "one", { version: ABSENT })).toBe(true);
    expect(await host.write("/n.md", "two", { version: ABSENT })).toBe(false);
    expect(files.get("/n.md")?.text).toBe("one");
  });
  it("reads with a version only the text that stands at it", async () => {
    const { $, files } = fakeEngine();
    files.set("/s.md", { text: "aaaa", version: 1 });
    const host = engineHost($);
    expect(await host.read("/s.md", { version: "1" })).toBe("aaaa");
    files.set("/s.md", { text: "bbbb", version: 2 });
    expect(await host.read("/s.md", { version: "1" })).toBeUndefined();
    expect(await host.read("/s.md")).toBe("bbbb");
    await expect(host.read("/missing")).rejects.toThrow(/ENOENT/);
  });
});

describe("environment and platform", () => {
  it("reads the variables it names", async () => {
    const host = engineHost(fakeEngine({ env: { HOME: "/h", XDG_DATA_HOME: "/d" } }).$);
    expect(await host.env("HOME")).toBe("/h");
    expect(await host.env("XDG_DATA_HOME")).toBe("/d");
    expect(await host.env("CLAUDE_CONFIG_DIR")).toBeUndefined();
  });
  it("asks the platform again when it got no answer, and keeps one it got", async () => {
    const answers = [undefined, "Darwin\n"];
    const run = vi.fn(async () => {
      const stdout = answers.shift();
      if (stdout === undefined) throw new Error("spawn uname ENOENT");
      return { exitCode: 0, stdout, stderr: "" };
    });
    const host = engineHost(fakeEngine({ run }).$);
    expect(await host.platform()).toBeUndefined();
    expect(await host.platform()).toBe("mac");
    expect(await engineHost(fakeEngine({ run }).$).platform()).toBe("mac");
    expect(run).toHaveBeenCalledTimes(2);
  });
});
