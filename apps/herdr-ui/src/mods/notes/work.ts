// The Notes tab's own steps, over the notes plugin's lib beside this file: the folder a space
// follows, the store that folder gets (the plugin's own script, with its safeguards), what the
// store holds, a search over it, and the session's badge for notes written since the repository
// was first seen.
import type { Host, Platform } from "@agents/host/contract.ts";
import {
  describe,
  fileTitle,
  sourceTopics,
  typeOf,
  type Entry as CatalogItem,
  type NoteType,
} from "@agents/notes/catalog.ts";
import {
  createLinks,
  ensureAt,
  handNote,
  linkNotice,
  loadGroups,
  memoryDirOf,
  placeOf,
  readBody,
  shelfOf,
  type Body,
  type Handing,
  type Place,
} from "@agents/notes/gather.ts";
import { MAX_READ_BYTES, type Way } from "@agents/notes/hand.ts";
import {
  LOOSE,
  written,
  type Group as ShelfGroup,
  type Note as ShelfNote,
} from "@agents/notes/shelf.ts";
import { storeRoot, type Ensured } from "@agents/notes/store.ts";
import { WALK_LIMITS } from "@agents/notes/walk.ts";
import { baseName } from "./present.ts";

export type { Body, Ensured, Handing, NoteType, Place, ShelfGroup, ShelfNote, Way };

export interface Note extends ShelfNote {
  path: string;
  type: NoteType;
}

export interface Group extends Omit<ShelfGroup, "notes"> {
  notes: Note[];
}

export interface PathGroup<N extends { id: string } = { id: string }> {
  label: string;
  notes: readonly N[];
}

export interface NoteRef {
  file: string;
  at: number;
}

export interface CatalogNote extends NoteRef {
  id: string;
  path?: string;
  type?: NoteType | string;
}

export interface CatalogEntry extends CatalogItem {
  pending?: boolean;
}

export type CatalogStatus = "read" | "pending" | "large" | "failed";

export interface CatalogOptions {
  read: (file: string) => Promise<string>;
  concurrency?: number;
  timeout?: number;
  clock?: () => number;
}

export interface Catalog {
  /** How many answers have come in: a view redraws when this moved. */
  version: () => number;
  /** How many entries it keeps: one per file. */
  size: () => number;
  /**
   * Asks for every note of `notes` not read at its time, and forgets the files not among them.
   * @returns The answers to what it asked, or nothing when every note was read already.
   */
  fill: (notes: readonly NoteRef[]) => Promise<undefined> | undefined;
  /**
   * What the catalogue says of a typed note: from its text when it was read at its time, else
   * from its path alone, with `pending` while the read is still out.
   */
  entry: (note: CatalogNote, sources?: ReadonlySet<string>) => CatalogEntry;
  /**
   * `fn(text)` of a note read at its time, worked out once per file, time and `name`, and kept
   * until the note is written again; undefined while it is not read, or can't be. Past the draw's
   * `budget` a value not yet worked out is undefined too, and left for `work`.
   */
  derive: <T>(note: NoteRef, name: string, fn: (text: string) => T) => T | undefined;
  /**
   * `fn()`, kept while `deps` are the same (`===`) and nothing was read or worked out since.
   */
  memo: <T>(name: string, deps: readonly unknown[], fn: () => T) => T | undefined;
  /** Lets `derive` work for `ms` from now (a draw's share), or without end with no argument. */
  budget: (ms?: number) => void;
  /** Whether a draw left values to work out. */
  owed: () => boolean;
  /** Works out what draws left, for up to `ms`; returns whether some is left. */
  work: (ms: number) => boolean;
  /**
   * Where a note's text stands: "read", "pending", "large" or "failed".
   */
  status: (note: NoteRef) => CatalogStatus;
  /** A note's text as read at its time; nothing while it is not, or when it can't be read. */
  cached: (note: NoteRef) => string | undefined;
  /** A note's text, read through the catalogue's queue and kept there. */
  text: (note: NoteRef) => Promise<string | undefined>;
}

export interface Follow {
  cwd: string | null;
  machine: string | null;
  space?: string | null;
  notesOn?: string;
}

export interface FollowSpace {
  id?: string | null;
  active?: boolean;
  folder?: string | null;
  machine?: string | null;
}

export interface FollowPane {
  pane?: string | null;
  cwd?: string | null;
}

export interface FollowFocused {
  pane?: string | null;
  cwd?: string | null;
  shown?: string | null;
  terminal?: string | null;
}

export interface FollowWorld {
  spaces?: readonly FollowSpace[];
  panes?: readonly FollowPane[];
  focused?: FollowFocused | null;
  notesOn?: string | null;
}

export interface NotesRan {
  exitCode: number;
  stdout: string;
  stderr?: string;
}

export interface NotesListed {
  name: string;
  kind: "file" | "dir" | "other";
  mtimeMs: number;
  size?: number;
}

export interface NotesStat {
  kind: "file" | "dir" | "other";
  size: number;
  realPath?: string;
  version?: string;
}

export type NotesEnvName = "HOME" | "XDG_CONFIG_HOME" | "XDG_DATA_HOME" | "CLAUDE_CONFIG_DIR";

export interface NotesHost {
  run: (
    argv: string[],
    o?: { cwd?: string; timeoutMs?: number; stdin?: string },
  ) => Promise<NotesRan | undefined>;
  list: (dir: string) => Promise<readonly NotesListed[]>;
  tree?: (dir: string, depth: number) => Promise<Map<string, NotesListed[]> | undefined>;
  stat: (path: string, o?: { version?: boolean }) => Promise<NotesStat | undefined>;
  read: (path: string) => Promise<string>;
  env: (name: NotesEnvName) => Promise<string | undefined>;
  platform: () => Promise<Platform | undefined>;
}

export interface NotesEnv {
  HOME?: string;
  XDG_DATA_HOME?: string;
  XDG_CONFIG_HOME?: string;
  CLAUDE_CONFIG_DIR?: string;
}

export interface Snapshot {
  key: string;
  repo: string | undefined;
  root: string | undefined;
  repoName: string | undefined;
  cwd: string | null;
  machine: string | null;
  place: Place;
  notice: string | undefined;
  unsupported: string | undefined;
  groups: Group[];
  sources: Set<string>;
  shelf: string | undefined;
  memory: string | undefined;
  badge: number;
  newest: Note | undefined;
  rev: string;
}

export type LookResult = Body | "gone" | undefined;

export interface CreateNotesOptions {
  host: NotesHost;
  home: string | null | undefined;
  env?: () => Promise<NotesEnv>;
  clock?: () => number;
  artifactsDir?: () => string | undefined;
}

export interface NotesService {
  load: (follow: Follow, options?: { fresh?: boolean }) => Promise<Snapshot>;
  snapshot: () => Snapshot | null;
  opened: (follow: Follow) => boolean;
  catalog: Catalog;
  entry: (note: CatalogNote) => CatalogEntry;
  read: (note: ShelfNote) => Promise<Body>;
  look: (note: ShelfNote) => Promise<LookResult>;
  hand: (note: ShelfNote, way: Way) => Promise<Handing>;
}

/** A note's text as the reader shows it, whatever it holds: its path below its group's folder. */
export const pathOf = (
  groups: readonly PathGroup[],
  note: { id: string; name: string },
): string => {
  const group = groupsBy(groups).get(note.id);
  return group && group.label !== LOOSE ? `${group.label}/${note.name}` : note.name;
};

/** groups → note id → its group: Files asks for every row, and a search over every group each time was 800². */
const byNote = new WeakMap<readonly PathGroup[], Map<string, PathGroup>>();
const groupsBy = (groups: readonly PathGroup[]): Map<string, PathGroup> => {
  let found = byNote.get(groups);
  if (!found) {
    found = new Map();
    for (const group of groups)
      for (const n of group.notes) if (!found.has(n.id)) found.set(n.id, group);
    byNote.set(groups, found);
  }
  return found;
};

const absolute = (path: unknown): string | undefined =>
  typeof path === "string" && path.startsWith("/") ? path : undefined;

/** A list's revision: the same for the same notes, their times and where the folder stands. */
const digest = (text: string): string => {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

interface RevisionInput {
  groups: readonly Pick<Group, "label" | "artefacts" | "isMemory" | "isArtifact" | "notes">[];
  place: Place;
  notice?: string;
  unsupported?: string;
}

/** A store's revision: what a search of it was answered from, and what makes the answer stale. */
const revisionOf = (snapshot: RevisionInput): string =>
  digest(
    JSON.stringify([
      snapshot.groups.map((group) => [
        group.label,
        group.artefacts,
        group.isMemory === true,
        group.isArtifact === true,
        group.notes.map((note) => [note.id, note.at]),
      ]),
      snapshot.place,
      snapshot.notice,
      snapshot.unsupported,
    ]),
  );

/** Reads the catalogue runs at once: one that never answers holds one of them, not the list. */
export const READS = 6;

/** A note's path below its store (`plans/x.md`; a loose one's own name), as its id holds it. */
export const storePathOf = (note: { id: string }): string =>
  note.id.slice(note.id.indexOf(":") + 1);

/**
 * The store's groups with every note's catalogue type (`note.type`) and its path below the store
 * (`note.path`), and the report topics that have sources: what a list needs before any note is read.
 */
export function typed(groups: readonly ShelfGroup[]): { groups: Group[]; sources: Set<string> } {
  const out: Group[] = groups.map((group) => ({
    ...group,
    notes: group.notes.map((note): Note => {
      const path = storePathOf(note);
      return {
        ...note,
        path,
        type: typeOf(path, {
          memory: group.isMemory === true,
          artifact: group.isArtifact === true,
        }),
      };
    }),
  }));
  const sources = sourceTopics(out.flatMap((group) => group.notes.map((note) => note.path)));
  return { groups: out, sources };
}

/** How long a read may hold one of the catalogue's slots before the next one takes it. */
export const READ_TIMEOUT = 10000;
/** A list's groups that took less than this (ms) last time are worked out in the draw itself. */
export const QUICK = 2;
/** How long a note that could not be read is left alone; it doubles with each failure, up to ten times. */
export const RETRY = 30000;

interface KnownRecord {
  at: number;
  text: string | undefined;
  fails: number;
  large?: boolean;
  retryAt?: number;
  derived?: Map<string, unknown>;
}

interface AskRecord {
  at: number;
  promise: Promise<string | undefined>;
}

interface ReadJob {
  note: NoteRef;
  ask: AskRecord;
  done: (text: string | undefined) => void;
  over: boolean;
  started: number;
}

interface EntryCache {
  at: number;
  read: boolean;
  sources: ReadonlySet<string> | undefined;
  has: boolean;
  entry: CatalogEntry;
}

interface MemoRecord {
  deps: readonly unknown[];
  version: number;
  value: unknown;
  took: number;
}

/**
 * The catalogue's reads and what they found, by file and the time it was written: a note is read
 * once for each time it is written, `concurrency` at a time. A read that has not answered within
 * `timeout` frees its slot and counts as one that failed; its answer, if it comes, still counts.
 * What it found is the note's text, kept within `MAX_READ_BYTES`, so a list that needs more than a
 * title (a plan's `PROGRESS.md`) takes it from here and reads nothing itself.
 *
 * A read that failed is read again `RETRY` later (longer after each failure), at the next `fill`.
 * One over `MAX_READ_BYTES` is not: its text is as large until it is written again. Herdr's
 * `readTextFile` stops at 1 MiB, which is more characters than `MAX_READ_BYTES`, so a text it cut
 * is over the limit and never taken for the whole note.
 */
export function createCatalog({
  read,
  concurrency = READS,
  timeout = READ_TIMEOUT,
  clock = () => Date.now(),
}: CatalogOptions): Catalog {
  /** file → { at, text, large?, retryAt?, fails }: `text` is undefined when it can't be read or is too large. */
  const known = new Map<string, KnownRecord>();
  /** file → { at, promise }: asked, and not answered yet. */
  const asked = new Map<string, AskRecord>();
  /** file → the time of the note as last asked for: a late answer for an older one is dropped. */
  const newest = new Map<string, number>();
  const queue: ReadJob[] = [];
  const running = new Set<ReadJob>();
  let active = 0;
  /** Goes up with every answer and every value worked out, so a view can tell it has more to draw. */
  let version = 0;
  /** file → { at, read, sources, has, entry }, one per file, so a redraw does not parse a note again. */
  const entries = new Map<string, EntryCache>();
  /** Until when a draw may work values out (`budget`); after it, `derive` leaves them to `work`. */
  let deadline = Infinity;
  /** `${file}\0${name}` → the step that works out a value a draw left for `work`. */
  const owed = new Map<string, () => void>();
  /** name → { deps, version, value } */
  const memos = new Map<string, MemoRecord>();

  const fresh = (note: NoteRef): boolean => {
    const found = known.get(note.file);
    return found?.at === note.at && (found.retryAt === undefined || clock() < found.retryAt);
  };

  const keep = (job: ReadJob, text: string | undefined): void => {
    const { file, at } = job.note;
    const large = typeof text === "string" && text.length > MAX_READ_BYTES;
    if (typeof text === "string" && !large) {
      known.set(file, { at, text, fails: 0 });
    } else {
      const prior = known.get(file);
      const fails = prior?.at === at ? prior.fails + 1 : 1;
      known.set(file, {
        at,
        text: undefined,
        fails,
        large,
        ...(large ? {} : { retryAt: clock() + RETRY * 2 ** Math.min(fails - 1, 3) }),
      });
    }
    version += 1;
  };

  /** `fn` of the note's text, kept on what was read: a note written again is worked out again. */
  const worked = <T>(found: KnownRecord, name: string, fn: (text: string) => T): T => {
    found.derived ??= new Map();
    if (!found.derived.has(name)) {
      found.derived.set(name, fn(found.text as string));
      version += 1;
    }
    return found.derived.get(name) as T;
  };

  /** An answer, or the end of the time a read had: the first frees the slot, a later one only counts. */
  function finish(job: ReadJob, text: string | undefined = undefined): void {
    const { file, at } = job.note;
    if (job.over) {
      if (typeof text === "string" && newest.get(file) === at) keep(job, text);
      return;
    }
    job.over = true;
    running.delete(job);
    active -= 1;
    if (asked.get(file) === job.ask) asked.delete(file);
    // An answer for a time the note has been written past is not what it says now.
    if (newest.get(file) === at) keep(job, text);
    const cur = known.get(file);
    job.done(cur?.at === at ? cur.text : undefined);
    pump();
  }

  function pump(): void {
    while (active < concurrency && queue.length) {
      const job = queue.shift();
      if (!job) break;
      active += 1;
      job.started = clock();
      running.add(job);
      Promise.resolve()
        .then(() => read(job.note.file))
        .then(
          (text) => finish(job, text),
          () => finish(job, undefined),
        );
    }
  }

  /** The note's text when it has been read at its time; asks for it otherwise. */
  function want(note: NoteRef): Promise<string | undefined> {
    const found = known.get(note.file);
    if (found && fresh(note)) return Promise.resolve(found.text);
    const pending = asked.get(note.file);
    if (pending?.at === note.at) return pending.promise;
    let done!: (text: string | undefined) => void;
    const promise = new Promise<string | undefined>((resolve) => {
      done = resolve;
    });
    const ask: AskRecord = { at: note.at, promise };
    asked.set(note.file, ask);
    newest.set(note.file, note.at);
    queue.push({ note, ask, done, over: false, started: 0 });
    pump();
    return promise;
  }

  return {
    version: () => version,
    size: () => entries.size,
    fill(notes) {
      // No `setTimeout`: a mod has none that works, and a call to it stops every read. The panel's
      // look, once a second, ends the reads that are out of time.
      for (const job of running) if (clock() - job.started >= timeout) finish(job);
      const files = new Set(notes.map((note) => note.file));
      for (const file of known.keys()) if (!files.has(file)) known.delete(file);
      for (const file of newest.keys()) if (!files.has(file)) newest.delete(file);
      for (const file of entries.keys()) if (!files.has(file)) entries.delete(file);
      const started = notes.filter((note) => !fresh(note) && asked.get(note.file)?.at !== note.at);
      for (const note of notes) if (!fresh(note)) want(note);
      return started.length ? Promise.all(started.map(want)).then(() => undefined) : undefined;
    },
    entry(note, sources) {
      const path = note.path ?? storePathOf(note);
      const memory = note.type === "memory";
      const artifact = note.type === "artifact";
      const found = known.get(note.file);
      if (found?.at !== note.at) {
        return {
          type: (note.type as NoteType | undefined) ?? typeOf(path, { memory, artifact }),
          title: fileTitle(path),
          pending: asked.has(note.file),
        };
      }
      // Asked for every note at every pass of a list: what is kept is found without a new string.
      const wasRead = found.text !== undefined;
      const kept = entries.get(note.file);
      if (kept?.at === note.at && kept.read === wasRead) {
        if (kept.sources === sources) return kept.entry;
        if (kept.has === Boolean(sources?.has(fileTitle(path)))) {
          kept.sources = sources;
          return kept.entry;
        }
      }
      const make = (): CatalogEntry => {
        const has = Boolean(sources?.has(fileTitle(path)));
        const entry: CatalogEntry = describe(path, found.text, { memory, artifact, sources });
        entries.set(note.file, { at: note.at, read: wasRead, sources, has, entry });
        version += 1;
        return entry;
      };
      if (clock() > deadline) {
        // Past the draw's share: the file name until `work` reads the note's title.
        owed.set(`${note.file}\0entry`, () => {
          make();
        });
        return {
          type: (note.type as NoteType | undefined) ?? typeOf(path, { memory, artifact }),
          title: fileTitle(path),
          pending: true,
        };
      }
      return make();
    },
    derive<T>(note: NoteRef, name: string, fn: (text: string) => T): T | undefined {
      const found = known.get(note.file);
      if (found?.at !== note.at || found.text === undefined) return undefined;
      if (found.derived?.has(name)) return found.derived.get(name) as T;
      if (clock() > deadline) {
        owed.set(`${note.file}\0${name}`, () => {
          const now = known.get(note.file);
          if (now?.at === note.at && now.text !== undefined) worked(now, name, fn);
        });
        return undefined;
      }
      return worked(found, name, fn);
    },
    memo<T>(name: string, deps: readonly unknown[], fn: () => T): T | undefined {
      const kept = memos.get(name);
      const same =
        kept !== undefined &&
        kept.deps.length === deps.length &&
        kept.deps.every((d, i) => d === deps[i]);
      if (same && kept.version === version) return kept.value as T;
      const make = (): T => {
        const start = clock();
        const value = fn();
        memos.set(name, { deps, version, value, took: clock() - start });
        return value;
      };
      if (deadline === Infinity) return make();
      // In a draw: what is kept for the same is drawn while the queue works out what follows it
      // (the store it was quick for may have grown since); with nothing kept, a pass that was
      // quick last time is run now, else the list says it is reading.
      const shown = kept !== undefined && kept.deps[0] === deps[0];
      if (!shown && kept && kept.took < QUICK && clock() <= deadline) return make();
      owed.set(`\0memo\0${name}`, make);
      return shown ? (kept.value as T) : undefined;
    },
    budget(ms = Infinity) {
      deadline = clock() + ms;
    },
    owed: () => owed.size > 0,
    work(ms) {
      const end = clock() + ms;
      const was = deadline;
      deadline = end; // what a step asks of `derive` is worked out in the same slice
      try {
        for (const [key, step] of owed) {
          if (clock() > end) return true;
          owed.delete(key);
          step();
        }
        return owed.size > 0;
      } finally {
        deadline = was;
      }
    },
    status(note) {
      const found = known.get(note.file);
      if (found?.at !== note.at) return "pending";
      if (found.text !== undefined) return "read";
      return found.large ? "large" : "failed";
    },
    cached(note) {
      const found = known.get(note.file);
      return found?.at === note.at ? found.text : undefined;
    },
    text: (note) => want(note),
  };
}

/**
 * Which repository a folder's store belongs to, the same from every worktree of it: the store's
 * name, which lives in the repository's common git directory, or the main checkout it is named
 * from. A folder with neither is only itself.
 */
export const repoKeyOf = (
  ensured: Pick<Ensured, "id" | "main"> | null | undefined,
  follow: Follow,
): string =>
  ensured?.id
    ? `id:${ensured.id}`
    : ensured?.main
      ? `main:${ensured.main}`
      : `follow:${followKey(follow)}`;

/**
 * The folder the Notes tab follows: the focused pane's, else the shown space's, and the machine
 * that folder is on. Notes are local, so a space, or a terminal shown outside a tab (`vps/t7`),
 * on another machine is a place they are not. `notesOn` is the machine they are on when it is not
 * this computer: a folder there is then the local one, and this computer's is not.
 */
export function followOf({
  spaces = [],
  panes = [],
  focused,
  notesOn = null,
}: FollowWorld = {}): Follow {
  const space = spaces.find((s) => s.active) ?? null;
  const pane = focused?.pane ? panes.find((p) => p.pane === focused.pane) : null;
  const folder = pane?.cwd || focused?.cwd || space?.folder || null;
  const cwd = folder === "/" ? "/" : folder?.replace(/\/+$/, "") || null;
  // Two terminals can stand elsewhere without a pane of their own: one a layout block draws (no
  // `pane`), and one a pane shows in place of its own (`shown`, `terminal.show` and a peek). An
  // address with a machine in it (`vps/t7`) is a folder on that machine, and nothing to read here.
  const away = [focused?.shown, focused?.pane ? null : focused?.terminal].find((address) =>
    address?.includes("/"),
  );
  const outside = away ? (away.split("/")[0] ?? null) : null;
  const at = outside || space?.machine || null;
  const machine = at === notesOn ? null : (at ?? "this computer");
  return { cwd, machine, space: space?.id ?? null, ...(notesOn ? { notesOn } : {}) };
}

/** What the tab follows, as one string a change can be seen in. */
export const followKey = (follow: Follow): string =>
  `${follow.machine ? `${follow.machine}:` : ""}${follow.cwd ?? ""}`;

/** `@agents/notes/gather.ts` expects `Host`, though the read-only steps here never write or remove. */
const asHost = (host: NotesHost): Host => host as unknown as Host;

/**
 * The Notes tab's state over a `Host` (see gather.ts): one link per folder, one list per load, and
 * the times the session first saw each repository, which is what the badge counts from.
 */
export function createNotes({
  host,
  home,
  env = async () => ({}),
  clock = () => Date.now(),
  artifactsDir = () => undefined,
}: CreateNotesOptions): NotesService {
  const links = createLinks();
  const catalog = createCatalog({ read: (file) => host.read(file), clock });
  /**
   * A repository's first sighting this session, and the last time its tab was opened: notes older
   * than the later of the two are no news. By repository (`repoKeyOf`), not by folder, so every
   * worktree of it counts the same notes, and opening one settles it for all of them.
   */
  const baselines = new Map<string, number>();
  /** The folders that were opened, and when: the store they lead to may not be named yet. */
  const openedAt = new Map<string, number>();
  let snapshot: Snapshot | null = null;
  /** The folder the last load was asked for: an answer to an older ask is not what is shown. */
  let wanted: string | null = null;

  const seen = (repo: string): number => {
    const existing = baselines.get(repo);
    if (existing !== undefined) return existing;
    const now = clock();
    baselines.set(repo, now);
    return now;
  };

  /** What the list says about the link: the plugin's words, less the command Herdr does not have. */
  const linkWords = (ensured: Ensured): string | undefined =>
    ensured.state === "busy"
      ? "Another session is setting up this repository's store. Open Notes again in a moment."
      : linkNotice(ensured);

  // What Claude Code's settings say about its memory folder, from the most particular file first:
  // Claude Code resolves the setting where the session runs, and Herdr shows a repository, not a session.
  const memorySetting = async (paths: readonly string[]): Promise<string | undefined> => {
    for (const path of paths.filter(Boolean)) {
      const text = await host.read(path).catch(() => undefined);
      if (!text) continue;
      try {
        const parsed: unknown = JSON.parse(text);
        const value =
          parsed && typeof parsed === "object" && "autoMemoryDirectory" in parsed
            ? (parsed as { autoMemoryDirectory?: unknown }).autoMemoryDirectory
            : undefined;
        if (typeof value === "string" && value.trim()) return value.trim();
      } catch (err) {
        // A settings file that is not JSON names no memory folder.
        void err;
      }
    }
    return undefined;
  };

  const memoryOf = async (
    environment: NotesEnv,
    root: string | undefined,
  ): Promise<string | undefined> => {
    const own = environment.HOME ?? home ?? undefined;
    const configDir =
      absolute(environment.CLAUDE_CONFIG_DIR) ?? (own ? `${own}/.claude` : undefined);
    if (!configDir || !root) return undefined;
    const setting = await memorySetting([
      `${root}/.claude/settings.local.json`,
      `${root}/.claude/settings.json`,
      `${configDir}/settings.json`,
    ]);
    return memoryDirOf({ setting, configDir, home: own, main: root });
  };

  /**
   * The followed folder's store as a snapshot: where it stands, its groups, and the notes written
   * since the session first saw this repository. Every answer — a store, a folder in no
   * repository, a space on another machine, no folder at all — takes the snapshot's place, so what
   * is drawn is never the folder before it. A slower answer for a folder the tab has left is
   * returned to whoever asked and does not take that place.
   */
  async function load(
    follow: Follow,
    { fresh = false }: { fresh?: boolean } = {},
  ): Promise<Snapshot> {
    const key = followKey(follow);
    wanted = key;
    /** The snapshot's place for this ask, unless a later ask has taken it. */
    const shown = (value: Snapshot): Snapshot => {
      if (wanted === key) snapshot = value;
      return value;
    };
    const base: Snapshot = {
      key,
      repo: undefined,
      root: undefined,
      repoName: undefined,
      cwd: follow.cwd,
      machine: follow.machine,
      place: "none",
      notice: undefined,
      unsupported: undefined,
      groups: [],
      sources: new Set(),
      shelf: undefined,
      memory: undefined,
      badge: 0,
      newest: undefined,
      rev: revisionOf({ groups: [], place: "none" }),
    };
    // Nothing to read here: no folder, or a folder on another machine. There is no fallback to
    // this computer, and the last repository's notes go with it.
    if (!follow.cwd) return shown(base);
    if (follow.machine)
      return shown({
        ...base,
        unsupported: follow.notesOn
          ? `Notes are on ${follow.notesOn}: ${follow.cwd} is on ${follow.machine}.`
          : `Notes is local only: ${follow.cwd} is on ${follow.machine}.`,
      });
    // `$XDG_DATA_HOME/agents/store` or `~/.local/share/agents/store`, as the plugin finds it.
    const environment = await env();
    const ensured = await links.get(follow.cwd, {
      ensure: (cwd) => ensureAt(asHost(host), cwd, storeRoot(environment)),
      clock,
      fresh,
    });
    const memory = await memoryOf(environment, ensured.root ?? follow.cwd);
    const agyId = artifactsDir();
    let agyDir: string | undefined;
    if (agyId && home) {
      for (const candidate of [
        `${home}/.gemini/antigravity-cli/brain/${agyId}`,
        `${home}/.gemini/antigravity/brain/${agyId}`,
      ]) {
        const at = await host.stat(candidate).catch(() => undefined);
        if (at?.kind === "dir") {
          agyDir = candidate;
          break;
        }
      }
    }
    const shelf = await shelfOf(asHost(host), ensured);
    // The store listed whole in one go where the host can: a folder at a time is a process each.
    const tree =
      shelf && host.tree
        ? await host.tree(shelf, WALK_LIMITS.depth + 1).catch(() => undefined)
        : undefined;
    // The walk counts a folder it can't list as empty. For the store's own folder, or one whose
    // notes are shown, that would drop them without a word: kept here, it fails the load instead.
    const failed = new Map<string, unknown>();
    const list = (folder: string): Promise<readonly NotesListed[]> => {
      const listed = tree?.get(folder);
      if (listed) return Promise.resolve(listed);
      return host.list(folder).catch((e: unknown) => {
        failed.set(folder, e);
        throw e;
      });
    };
    const { groups, sources } = typed(
      await loadGroups(asHost({ ...host, list }), ensured, memory, agyDir),
    );
    const had = snapshot?.key === key ? snapshot.groups.flatMap((group) => group.notes) : [];
    for (const [folder, e] of failed)
      if (folder === shelf || had.some((note) => note.file.startsWith(`${folder}/`))) throw e;
    // A store that is linked but can't be entered lists as empty: that is a failure, not "No notes yet".
    if (placeOf(ensured) === "store" && !shelf)
      throw new Error(
        "The store behind .agents/store can't be opened: it is not a folder this user can enter.",
      );
    // What an agent wrote since the repository was first seen — read again now, because the tab may
    // have been opened while the store was read, which settles what is news. Memory is Claude's own
    // and is no news of the store.
    const repo = repoKeyOf(ensured, follow);
    const since = Math.max(seen(repo), openedAt.get(key) ?? 0);
    baselines.set(repo, since);
    const news = written(groups, since) as Note[];
    const place = placeOf(ensured);
    const notice = linkWords(ensured);
    return shown({
      ...base,
      repo,
      root: ensured.root,
      // The repository's own name, the same from every worktree: its main checkout's folder.
      repoName: baseName(ensured.main ?? follow.cwd),
      place,
      notice,
      groups,
      sources,
      shelf,
      memory,
      badge: news.length,
      newest: news[0],
      rev: revisionOf({ ...base, place, notice, groups }),
    });
  }

  return {
    load,
    snapshot: () => snapshot,
    opened(follow) {
      const key = followKey(follow);
      const now = clock();
      openedAt.set(key, now);
      if (snapshot?.key !== key || !snapshot.repo) return false;
      baselines.set(snapshot.repo, Math.max(baselines.get(snapshot.repo) ?? 0, now));
      if (!snapshot.badge) return false;
      snapshot = { ...snapshot, badge: 0, newest: undefined };
      return true;
    },
    catalog,
    entry: (note) => catalog.entry(note, snapshot?.sources),
    read: (note) => readBody(asHost(host), note, { raw: true }),
    look: async (note) => {
      const at = await host.stat(note.file).catch(() => null);
      if (at === undefined) return "gone";
      if (at?.kind !== "file") return undefined;
      return readBody(asHost(host), note, { raw: true });
    },
    hand: (note, way) => handNote(asHost(host), note, way),
  };
}
