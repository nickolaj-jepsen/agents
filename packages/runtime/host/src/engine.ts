/**
 * The host over Claude Code's engine, for a mod: `$.process`, `$.fs` and `$.env`. A version is
 * the engine's own `$.fs` version, which it reads from the file's size and times: a rewrite of as
 * many bytes within one tick of the volume's clock can keep it, which the engine documents.
 *
 * The engine takes `$` handed only to a function declared at the top of a module, so a mod calls
 * `engineHost($)` in its hook and hands the lib what it answers.
 */
import {
  ABSENT,
  platformOfUname,
  type Condition,
  type EnvName,
  type Host,
  type Listed,
  type Platform,
  type Ran,
  type Version,
} from "./contract.ts";

/** The part of the engine's `$` the host is made of: a mod's `EngineInterface` is one. */
export type Engine = {
  process: {
    run(
      argv: readonly string[],
      init?: { cwd?: string; stdin?: string; timeoutMs?: number },
    ): Promise<{ exitCode: number; stdout: string; stderr: string }>;
  };
  fs: {
    read(path: string): Promise<string>;
    write: {
      (path: string, data: string): Promise<void>;
      (
        path: string,
        data: string,
        options: { ifVersion: number },
      ): Promise<{ isSet: boolean; version: number }>;
    };
    remove: {
      (path: string): Promise<void>;
      (
        path: string,
        options: { ifVersion: number },
      ): Promise<{ isDeleted: boolean; version: number }>;
    };
    list(path?: string): Promise<readonly Listed[]>;
    stat(
      path: string,
      options?: { resolve?: boolean },
    ): Promise<{ kind: Listed["kind"]; size: number; realPath?: string; version?: number }>;
  };
  env: { get(name: string): Promise<string | undefined> };
};

/** The engine's answer to a missing path ends ` failed: ENOENT`; a test engine's deny names it. */
const isMissing = (error: unknown) =>
  /\b(ENOENT|ENOTDIR)\b/.test(error instanceof Error ? error.message : String(error));

/** The engine's version as the contract's, and back: a whole number above 0, or 0 for absent. */
const versionOf = (n: number | undefined): Version | undefined =>
  n === undefined ? undefined : String(n);
const engineVersion = (v: Version): number | undefined => (/^\d+$/.test(v) ? Number(v) : undefined);

/** The platform, once it was answered: a call that got no answer leaves it to be asked again. */
let platformAsked: Promise<Platform | undefined> | undefined;

/** The engine as the contract's host. */
export function engineHost($: Engine): Host {
  const run = async (argv: readonly string[], o: Parameters<Host["run"]>[1] = {}) => {
    try {
      const r = await $.process.run(argv, {
        timeoutMs: o.timeoutMs ?? 30_000,
        ...(o.cwd ? { cwd: o.cwd } : {}),
        ...(o.stdin !== undefined ? { stdin: o.stdin } : {}),
      });
      return { exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr } satisfies Ran;
    } catch {
      // It could not start, or it was still running when its time was up.
      return undefined;
    }
  };
  const stat: Host["stat"] = async (path) => {
    const at = await $.fs.stat(path, { resolve: true }).catch((error: unknown) => {
      if (isMissing(error)) return undefined;
      throw error;
    });
    if (!at) return undefined;
    const version = versionOf(at.version);
    return {
      kind: at.kind,
      size: at.size,
      ...(at.realPath !== undefined ? { realPath: at.realPath } : {}),
      ...(version !== undefined ? { version } : {}),
    };
  };
  const read = async (path: string, o?: Condition) => {
    if (o?.version === undefined) return $.fs.read(path);
    const text = await $.fs.read(path).catch((error: unknown) => {
      if (isMissing(error)) return undefined;
      throw error;
    });
    // Asked after the read: a version is not given back once left, so the text read was its.
    const now = text === undefined ? undefined : await stat(path);
    return now?.version === o.version ? text : undefined;
  };
  return {
    run,
    read: read as Host["read"],
    write: async (path, text, o) => {
      if (o?.version === undefined) {
        await $.fs.write(path, text);
        return true;
      }
      const ifVersion = engineVersion(o.version);
      if (ifVersion === undefined) return false;
      return (await $.fs.write(path, text, { ifVersion })).isSet;
    },
    remove: async (path, o) => {
      if (o?.version === undefined) {
        // Not there is removed already.
        await $.fs.remove(path).catch((error: unknown) => {
          if (!isMissing(error)) throw error;
        });
        return true;
      }
      const ifVersion = engineVersion(o.version);
      if (ifVersion === undefined) return false;
      const done = await $.fs.remove(path, { ifVersion }).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
        return undefined;
      });
      if (done?.isDeleted) return true;
      // Nothing deleted for `ABSENT` is right when nothing is there.
      return o.version === ABSENT && (await stat(path)) === undefined;
    },
    list: async (dir) =>
      (await $.fs.list(dir)).map((e): Listed => ({
        name: e.name,
        kind: e.kind,
        size: e.size,
        mtimeMs: e.mtimeMs,
      })),
    stat,
    env: (name: EnvName) => {
      // The engine reads a variable only by a name written out.
      switch (name) {
        case "HOME":
          return $.env.get("HOME");
        case "XDG_CONFIG_HOME":
          return $.env.get("XDG_CONFIG_HOME");
        case "XDG_DATA_HOME":
          return $.env.get("XDG_DATA_HOME");
        case "CLAUDE_CONFIG_DIR":
          return $.env.get("CLAUDE_CONFIG_DIR");
      }
    },
    platform: () => {
      const asked = (platformAsked ??= run(["uname", "-s"], { timeoutMs: 2000 }).then(
        platformOfUname,
      ));
      return asked.then((platform) => {
        if (platform === undefined && platformAsked === asked) platformAsked = undefined;
        return platform;
      });
    },
  };
}
