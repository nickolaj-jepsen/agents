/**
 * What both halves do over a `Host`: link the checkout to its store, walk the store and the
 * harness's memory, read a note, and hand one to an app. Pure: Claude Code's host is the
 * engine, pi's is node, and the commands and the words said are the same in both.
 */
import { openConfig, type Host } from "@agents/host/contract.ts";
import { DETACH } from "@agents/launch/apps.ts";
import { type LoadHost, loadApps } from "@agents/launch/load.ts";
import { clean } from "./clean.ts";
import { handOff, tooLarge, type Way } from "./hand.ts";
import {
  artifactsGroup,
  claudeMemoryDir,
  memoryGroup,
  shelve,
  type Group,
  type Note,
} from "./shelf.ts";
import { ensureArgv, hasStore, LINK, noticeOf, readEnsure, type Ensured } from "./store.ts";
import { walk, type WalkLimits } from "./walk.ts";

/** Whether the folder has a store: it does, it is in no repository, or the store could not be set up. */
export type Place = "store" | "outside" | "none";

/** What a reader shows of a note: its text, or why it is not read here. */
export type Body = { text: string; raw?: string } | { problem: string };

/**
 * How long the link script may run: well over the few seconds it waits on a store another session
 * holds, so that wait ends as `busy` (which says so) and not as a run that timed out.
 */
export const ENSURE_TIMEOUT_MS = 10_000;
const PROBE_TIMEOUT_MS = 3000;
/** A memory folder is flat: a few levels and a few hundred files are all it holds. */
const MEMORY_LIMITS: WalkLimits = { depth: 2, files: 500 };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Names the store of the repository `cwd` is in and links the checkout to it; never throws.
 * @param stores The folder every store is in (`storeRoot`); nothing when no home is known.
 */
export async function ensureAt(
  host: Host,
  cwd: string,
  stores: string | undefined,
): Promise<Ensured> {
  if (!stores) return { state: "failed", detail: "neither XDG_DATA_HOME nor HOME is set" };
  const ran = await host
    .run(ensureArgv(cwd, stores), { timeoutMs: ENSURE_TIMEOUT_MS })
    .catch(() => undefined);
  if (!ran) return { state: "failed", detail: "the script did not run" };
  return readEnsure(ran.stdout);
}

/** Where the folder stands, for what the screen says. */
export const placeOf = (e: Ensured): Place =>
  e.state === "not-git" ? "outside" : hasStore(e) ? "store" : "none";

/**
 * What to tell the person once about a link that is not simply there, ready to draw: its words
 * name paths a repository chose, so they have no control character.
 */
export const noticeText = (e: Ensured): string | undefined => {
  const text = noticeOf(e);
  return text === undefined ? undefined : clean(text);
};

/**
 * What the list says about the link over its rows: the link's notice, or that another session
 * held the store too long to wait for.
 */
export const linkNotice = (e: Ensured): string | undefined =>
  noticeText(e) ??
  (e.state === "busy"
    ? "Another session is setting up this repository's store. Open /notes again in a moment."
    : undefined);

/** Whether a link is worth asking about again later: another session held it, or it failed. */
export const isSettled = (e: Ensured) => e.state !== "busy" && e.state !== "failed";

/** How long a folder whose link failed, was busy or timed out is left alone. */
export const BACKOFF_MS = 30_000;

/** What an ask for a link brings: how to make one, the time, and whether to ask at once. */
export type LinkAsk = {
  /** Makes the link; it runs once for each ask that is not answered from what is known. */
  ensure: (cwd: string) => Promise<Ensured>;
  /** The time in ms, which the back-off is told by. */
  clock: () => number | Promise<number>;
  /** The person opened /notes: ask now, back-off or not. */
  fresh?: boolean;
};

/** The links of the folders a session ran in. */
export type Links = {
  /**
   * The folder's link. One that is settled is made once. One that failed, was busy or timed out
   * is not asked about again for `BACKOFF_MS`, so a stuck store cannot stall every hook.
   */
  get(cwd: string, ask: LinkAsk): Promise<Ensured>;
};

type Linked = { ensured: Ensured; until: number };

/**
 * How long an ask that has not ended is waited on. The script stops at `ENSURE_TIMEOUT_MS`, so one
 * still out past this never will: its task was cancelled (Herdr ends a closed view's tasks).
 */
export const ASK_GONE_MS = 2 * ENSURE_TIMEOUT_MS;

/** One ask for a folder's link: its answer, when it began, and whether it ended. */
type Ask = { linked: Promise<Linked>; since?: number; over: boolean };

/** The links of a session, shared by both harnesses so they back off the same way. */
export function createLinks(): Links {
  const entries = new Map<string, Ask>();
  return {
    get(cwd, { ensure, clock, fresh = false }) {
      const prior = entries.get(cwd);
      const ask = { over: false } as Ask;
      // Chained behind the folder's last ask: two asks together are one run.
      ask.linked = (async (): Promise<Linked> => {
        try {
          ask.since = await clock();
          // An ask whose task was cancelled never ends, and would hold every later one with it.
          const gone =
            prior?.over === false &&
            prior.since !== undefined &&
            ask.since - prior.since > ASK_GONE_MS;
          const last = gone ? undefined : await prior?.linked.catch(() => undefined);
          if (last) {
            if (isSettled(last.ensured)) return last;
            if (!fresh && (await clock()) < last.until) return last;
          }
          const ensured = await ensure(cwd).catch((): Ensured => ({
            state: "failed",
            detail: "the script did not run",
          }));
          return { ensured, until: isSettled(ensured) ? 0 : (await clock()) + BACKOFF_MS };
        } finally {
          ask.over = true;
        }
      })();
      entries.set(cwd, ask);
      return ask.linked.then((linked) => linked.ensured);
    },
  };
}

/**
 * The folder the list walks: where the checkout's `.agents/store` lands, links followed. That
 * is the store itself when it is linked, and the folder an agent writes to when it is not.
 */
export async function shelfOf(host: Host, e: Ensured): Promise<string | undefined> {
  if (!hasStore(e) || !e.root) return undefined;
  const at = await host.stat(`${e.root}/${LINK}`).catch(() => undefined);
  return at?.realPath;
}

/**
 * Claude Code's memory folder for the checkout: the `autoMemoryDirectory` setting when it
 * is an absolute path or starts with `~/` (the home), else the one named after the main checkout
 * under the configuration directory: a relative path or a bare `~` counts as unset, as it does
 * for Claude Code. Nothing outside git, where there is no main checkout.
 */
export function memoryDirOf(o: {
  setting: unknown;
  configDir: string | undefined;
  home: string | undefined;
  main: string | undefined;
}): string | undefined {
  const dir = typeof o.setting === "string" ? o.setting.trim() : "";
  if (dir.startsWith("/")) return dir;
  if (dir.startsWith("~/") && o.home) return `${o.home}${dir.slice(1)}`;
  const config = o.configDir || (o.home ? `${o.home}/.claude` : undefined);
  return config && o.main ? claudeMemoryDir(config, o.main) : undefined;
}

/**
 * The groups the list shows: the store's folders, then the harness's memory and Antigravity
 * artifacts when present.
 * @param memoryDir Where the harness keeps its memory of the project; none for pi.
 * @param artifactsDir Antigravity's active conversation brain folder; none outside agy.
 */
export async function loadGroups(
  host: Host,
  e: Ensured,
  memoryDir?: string,
  artifactsDir?: string,
): Promise<Group[]> {
  const dir = await shelfOf(host, e);
  const groups = dir ? shelve(dir, await walk(host.list, dir)) : [];
  if (memoryDir) {
    const memory = memoryGroup(memoryDir, await walk(host.list, memoryDir, MEMORY_LIMITS));
    if (memory) groups.push(memory);
  }
  if (artifactsDir) {
    const artifacts = artifactsGroup(
      artifactsDir,
      await walk(host.list, artifactsDir, MEMORY_LIMITS),
    );
    if (artifacts) groups.push(artifacts);
  }
  return groups;
}

/**
 * A note's text for the reader, or why it is not read here. `raw` also gives the file's own text,
 * which a write must compare with: `text` is cleaned for drawing.
 */
export async function readBody(host: Host, note: Note, o: { raw?: boolean } = {}): Promise<Body> {
  const at = await host.stat(note.file).catch(() => undefined);
  const bytes = at?.kind === "file" ? at.size : undefined;
  if (bytes === undefined) return { problem: "This note is no longer in the store." };
  const big = tooLarge(bytes);
  if (big) return { problem: big };
  try {
    const text = await host.read(note.file);
    return o.raw ? { text: clean(text), raw: text } : { text: clean(text) };
  } catch (error) {
    return { problem: clean(`Couldn't read this note: ${message(error)}`) };
  }
}

/** How a hand-off went: the app it went to, or why none took it. */
export type Handing = { app: string } | { problem: string };

/**
 * The loading `@agents/launch` does, over this host: a probe and a readiness check run to their
 * end in a given time, in no folder of their own, and `open.json` is read through the host.
 */
const loaderOf = (host: Host): LoadHost => ({
  run: (argv, timeoutMs) => host.run(argv, { timeoutMs }),
  config: () => openConfig(host),
});

/**
 * Hands a note to the first installed app that takes a file, or an HTML note to the first that
 * takes a link, from the person's `open.json` over the built-in table, and starts it detached.
 * Apps are loaded the way a menu loads them: one that says it is not set up is passed over.
 */
export async function handNote(host: Host, note: Note, way: Way): Promise<Handing> {
  const { config, installed } = await loadApps(loaderOf(host), { probeMs: PROBE_TIMEOUT_MS });
  const handed = handOff(config.apps, installed, note.file, way);
  if ("problem" in handed) return { problem: clean(handed.problem) };
  // Detached: a run that waits would wait for a graphical app's output to close.
  const ran = await host
    .run([...DETACH, ...handed.argv], { cwd: handed.cwd, timeoutMs: PROBE_TIMEOUT_MS })
    .catch(() => undefined);
  return ran?.exitCode === 0
    ? { app: handed.label }
    : { problem: clean(`Couldn't start ${handed.label} (${handed.argv[0]}).`) };
}
