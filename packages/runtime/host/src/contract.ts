/**
 * What a harness gives the code both halves share: its processes, files, environment and platform.
 * Pure, so a lib takes it: a pi half hands over `nodeHost` (`./node.ts`), a mod `engineHost`
 * (`./engine.ts`), and a spec a fake.
 */
import { configPath, type Platform } from "@agents/launch/apps.ts";

export type { Platform };

/** A program run to its end: the status it exited with and what it printed. */
export type Ran = { exitCode: number; stdout: string; stderr: string };

export type RunOptions = {
  /** The folder it runs in; absent, the harness's own. */
  cwd?: string;
  /** How long it may run before it is killed and counts as not run; 30 s when absent. */
  timeoutMs?: number;
  /** Text written to its standard input, which is then closed. */
  stdin?: string;
};

/**
 * What a file's content stands at, to hand back to `read`, `write` or `remove`, which refuse when
 * it stands at another. Opaque: compare two only for equality, and only from one host.
 */
export type Version = string;

/** The version of a name that is not there: a write with it creates the file only while absent. */
export const ABSENT: Version = "0";

/** Refuses unless the name still stands at `version`. */
export type Condition = { version?: Version };

/** One entry of a folder as it stands, a link not followed: a link is `other`. */
export type Listed = {
  name: string;
  kind: "file" | "dir" | "other";
  /** A file's bytes; 0 for every other kind. */
  size: number;
  /** When a file was last written, in ms since the epoch; 0 for every other kind. */
  mtimeMs: number;
};

/** What a path leads to, every link followed. */
export type Stat = {
  /**
   * What it leads to. On Node a link that leads nowhere is `other`, size 0, with no `realPath`, and
   * a look the system refuses (EACCES) rejects. The engine's adapter hands on what the engine's own
   * `stat` answers for both, which may be `other`, a rejection, or nothing for a path it calls
   * missing.
   */
  kind: "file" | "dir" | "other";
  /** A file's bytes. */
  size: number;
  /** Where it lands, absolute, every link followed; absent when the harness cannot say. */
  realPath?: string;
  /**
   * What a file stands at now. Given only when asked for (`stat(path, { version: true })`; the
   * engine's adapter always gives it) and absent for what is no file, or when the harness gives
   * none, and nothing can be refused on it then.
   */
  version?: Version;
};

/** The variables a host reads: Claude Code's engine reads a variable only by a name written out. */
export type EnvName = "HOME" | "XDG_CONFIG_HOME" | "XDG_DATA_HOME" | "CLAUDE_CONFIG_DIR";

export type Host = {
  /**
   * Runs a program to its end, no shell. Nothing when it could not be started (not installed, no
   * such folder) or ran out of time; otherwise its exit status, non-zero too, with both streams.
   */
  run(argv: readonly string[], o?: RunOptions): Promise<Ran | undefined>;
  /**
   * A file's text. With a version, nothing when the file no longer stands at it, so the text is
   * the version's. Rejects when it cannot be read.
   */
  read(path: string): Promise<string>;
  read(path: string, o: Condition): Promise<string | undefined>;
  /**
   * Writes a file whole, making its folders for a write that goes ahead. With a version, only while
   * the file stands at it (`ABSENT`: only while there is none); false when refused, and nothing is
   * written and no folder made.
   *
   * To refuse a write over a file that changed since it was looked at: `stat(path, { version: true })`
   * first, then `read(path, { version })` (nothing back means it changed), then `write` or `remove`
   * with that version. On Node the check and the write are two steps, so a writer between them is
   * not caught and a file put back to the same bytes matches; the engine checks at the write.
   */
  write(path: string, text: string, o?: Condition): Promise<boolean>;
  /**
   * Removes a file. With a version, only while the file stands at it; false when refused. A name
   * that is not there is removed already: true with none or `ABSENT` (nothing is done), false for
   * any other version.
   */
  remove(path: string, o?: Condition): Promise<boolean>;
  /** A folder's entries; rejects when it cannot be listed. */
  list(dir: string): Promise<Listed[]>;
  /**
   * What a path leads to; nothing when nothing is there. Hashing a file to give its `version`
   * reads it whole on Node, so ask for it only to guard a write or a remove.
   */
  stat(path: string, o?: { version?: boolean }): Promise<Stat | undefined>;
  env(name: EnvName): Promise<string | undefined>;
  /**
   * The platform it runs on; nothing when it could not be asked, which is asked again next time
   * rather than assumed.
   */
  platform(): Promise<Platform | undefined>;
};

/**
 * `open.json`'s text, when there is one, and the platform its apps are for: a platform that could
 * not be asked is read as linux for this load alone.
 */
export async function openConfig(
  host: Pick<Host, "env" | "stat" | "read" | "platform">,
): Promise<{ text: string | undefined; platform: Platform }> {
  const [home, xdg, platform] = await Promise.all([
    host.env("HOME"),
    host.env("XDG_CONFIG_HOME"),
    host.platform().catch(() => undefined),
  ]);
  const path = configPath({ HOME: home, XDG_CONFIG_HOME: xdg });
  const at = path ? await host.stat(path).catch(() => undefined) : undefined;
  const text =
    at?.kind === "file" && path ? await host.read(path).catch(() => undefined) : undefined;
  return { text, platform: platform ?? "linux" };
}

/** The platform `uname -s` names; nothing for an answer that is no name. */
export function platformOfUname(ran: Ran | undefined): Platform | undefined {
  if (ran?.exitCode !== 0) return undefined;
  const name = ran.stdout.trim();
  if (name === "Darwin") return "mac";
  if (/^(?:MINGW|MSYS|CYGWIN)/i.test(name)) return "windows";
  return name ? "linux" : undefined;
}
