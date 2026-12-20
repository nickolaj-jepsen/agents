// The Notes tab's own steps, over the notes plugin's lib beside this file: the folder a space
// follows, the store that folder gets (the plugin's own script, with its safeguards), what the
// store holds, a search over it, and the session's badge for notes written since the repository
// was first seen.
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
} from "@agents/notes/gather.ts";
import { MAX_READ_BYTES } from "@agents/notes/hand.ts";
import { baseName } from "./present.js";
import { LOOSE, written } from "@agents/notes/shelf.ts";
import { describe, fileTitle, sourceTopics, typeOf } from "@agents/notes/catalog.ts";
import { storeRoot } from "@agents/notes/store.ts";
import { WALK_LIMITS } from "@agents/notes/walk.ts";

/** A note's text as the reader shows it, whatever it holds: its path below its group's folder. */
export const pathOf = (groups, note) => {
  const group = groupsBy(groups).get(note.id);
  return group && group.label !== LOOSE ? `${group.label}/${note.name}` : note.name;
};

/** groups → note id → its group: Files asks for every row, and a search over every group each time was 800². */
const byNote = new WeakMap();
const groupsBy = (groups) => {
  let found = byNote.get(groups);
  if (!found) {
    found = new Map();
    for (const group of groups)
      for (const n of group.notes) if (!found.has(n.id)) found.set(n.id, group);
    byNote.set(groups, found);
  }
  return found;
};

const absolute = (path) => (typeof path === "string" && path.startsWith("/") ? path : undefined);

/** A list's revision: the same for the same notes, their times and where the folder stands. */
const digest = (text) => {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

/** A store's revision: what a search of it was answered from, and what makes the answer stale. */
const revisionOf = (snapshot) =>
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
export const storePathOf = (note) => note.id.slice(note.id.indexOf(":") + 1);

/**
 * The store's groups with every note's catalogue type (`note.type`) and its path below the store
 * (`note.path`), and the report topics that have sources: what a list needs before any note is read.
 */
export function typed(groups) {
  const out = groups.map((group) => ({
    ...group,
    notes: group.notes.map((note) => {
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
 * @param read A file's whole text; a rejection is a note that can't be read.
 */
export function createCatalog({
  read,
  concurrency = READS,
  timeout = READ_TIMEOUT,
  clock = () => Date.now(),
}) {
  /** file → { at, text, large?, retryAt?, fails }: `text` is undefined when it can't be read or is too large. */
  const known = new Map();
  /** file → { at, promise }: asked, and not answered yet. */
  const asked = new Map();
  /** file → the time of the note as last asked for: a late answer for an older one is dropped. */
  const newest = new Map();
  const queue = [];
  const running = new Set();
  let active = 0;
  /** Goes up with every answer and every value worked out, so a view can tell it has more to draw. */
  let version = 0;
  /** file → { at, read, sources, has, entry }, one per file, so a redraw does not parse a note again. */
  const entries = new Map();
  /** Until when a draw may work values out (`budget`); after it, `derive` leaves them to `work`. */
  let deadline = Infinity;
  /** `${file}\0${name}` → the step that works out a value a draw left for `work`. */
  const owed = new Map();
  /** name → { deps, version, value } */
  const memos = new Map();

  const fresh = (note) => {
    const found = known.get(note.file);
    return found?.at === note.at && (found.retryAt === undefined || clock() < found.retryAt);
  };

  const keep = (job, text) => {
    const { file, at } = job.note;
    const large = typeof text === "string" && text.length > MAX_READ_BYTES;
    if (typeof text === "string" && !large) {
      known.set(file, { at, text, fails: 0 });
    } else {
      const fails = known.get(file)?.at === at ? known.get(file).fails + 1 : 1;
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
  const worked = (found, name, fn) => {
    found.derived ??= new Map();
    if (!found.derived.has(name)) {
      found.derived.set(name, fn(found.text));
      version += 1;
    }
    return found.derived.get(name);
  };

  /** An answer, or the end of the time a read had: the first frees the slot, a later one only counts. */
  function finish(job, text = undefined) {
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
    job.done(known.get(file)?.at === at ? known.get(file).text : undefined);
    pump();
  }

  function pump() {
    while (active < concurrency && queue.length) {
      const job = queue.shift();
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
  function want(note) {
    if (fresh(note)) return Promise.resolve(known.get(note.file).text);
    const pending = asked.get(note.file);
    if (pending?.at === note.at) return pending.promise;
    let done;
    const promise = new Promise((resolve) => (done = resolve));
    const ask = { at: note.at, promise };
    asked.set(note.file, ask);
    newest.set(note.file, note.at);
    queue.push({ note, ask, done, over: false });
    pump();
    return promise;
  }

  return {
    /** How many answers have come in: a view redraws when this moved. */
    version: () => version,
    /** How many entries it keeps: one per file. */
    size: () => entries.size,
    /**
     * Asks for every note of `notes` not read at its time, and forgets the files not among them.
     * @returns The answers to what it asked, or nothing when every note was read already.
     */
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
    /**
     * What the catalogue says of a typed note: from its text when it was read at its time, else
     * from its path alone, with `pending` while the read is still out.
     * @param sources The report topics that have sources (`typed`).
     */
    entry(note, sources) {
      const path = note.path ?? storePathOf(note);
      const memory = note.type === "memory";
      const artifact = note.type === "artifact";
      const found = known.get(note.file);
      if (found?.at !== note.at) {
        return {
          type: note.type ?? typeOf(path, { memory, artifact }),
          title: fileTitle(path),
          pending: asked.has(note.file),
        };
      }
      // Asked for every note at every pass of a list: what is kept is found without a new string.
      const read = found.text !== undefined;
      const kept = entries.get(note.file);
      if (kept?.at === note.at && kept.read === read) {
        if (kept.sources === sources) return kept.entry;
        if (kept.has === Boolean(sources?.has(fileTitle(path)))) {
          kept.sources = sources;
          return kept.entry;
        }
      }
      const make = () => {
        const has = Boolean(sources?.has(fileTitle(path)));
        const entry = describe(path, found.text, { memory, artifact, sources });
        entries.set(note.file, { at: note.at, read, sources, has, entry });
        version += 1;
      };
      if (clock() > deadline) {
        // Past the draw's share: the file name until `work` reads the note's title.
        owed.set(`${note.file}\0entry`, make);
        return {
          type: note.type ?? typeOf(path, { memory, artifact }),
          title: fileTitle(path),
          pending: true,
        };
      }
      make();
      return entries.get(note.file).entry;
    },
    /**
     * `fn(text)` of a note read at its time, worked out once per file, time and `name`, and kept
     * until the note is written again; undefined while it is not read, or can't be. Past the draw's
     * `budget` a value not yet worked out is undefined too, and left for `work`.
     * @template T
     * @param {{ file: string, at: number }} note
     * @param {string} name
     * @param {(text: string) => T} fn
     * @returns {T | undefined}
     */
    derive(note, name, fn) {
      const found = known.get(note.file);
      if (found?.at !== note.at || found.text === undefined) return undefined;
      if (found.derived?.has(name)) return found.derived.get(name);
      if (clock() > deadline) {
        owed.set(`${note.file}\0${name}`, () => {
          const now = known.get(note.file);
          if (now?.at === note.at && now.text !== undefined) worked(now, name, fn);
        });
        return undefined;
      }
      return worked(found, name, fn);
    },
    /**
     * `fn()`, kept while `deps` are the same (`===`) and nothing was read or worked out since: a
     * list's groups, once per revision of the store and of what the catalogue knows. The first dep
     * names what is shown (the store's folder, the filter): past the draw's `budget`, a value for
     * the same is drawn as it was and worked out again by `work`, so 800 answers are not 800 passes.
     * A draw never works out a successor to what it has kept for the same: `work` does. With
     * nothing kept, it works it out only when it took under `QUICK` ms last time; else undefined.
     * @template T
     * @param {string} name
     * @param {unknown[]} deps
     * @param {() => T} fn
     * @returns {T | undefined}
     */
    memo(name, deps, fn) {
      const kept = memos.get(name);
      const same = kept?.deps.length === deps.length && kept.deps.every((d, i) => d === deps[i]);
      if (same && kept.version === version) return kept.value;
      const make = () => {
        const start = clock();
        const value = fn();
        memos.set(name, { deps, version, value, took: clock() - start });
        return value;
      };
      if (deadline === Infinity) return make();
      // In a draw: what is kept for the same is drawn while the queue works out what follows it
      // (the store it was quick for may have grown since); with nothing kept, a pass that was
      // quick last time is run now, else the list says it is reading.
      const shown = kept?.deps[0] === deps[0];
      if (!shown && kept && kept.took < QUICK && clock() <= deadline) return make();
      owed.set(`\0memo\0${name}`, make);
      return shown ? kept.value : undefined;
    },
    /** Lets `derive` work for `ms` from now (a draw's share), or without end with no argument. */
    budget(ms = Infinity) {
      deadline = clock() + ms;
    },
    /** Whether a draw left values to work out. */
    owed: () => owed.size > 0,
    /**
     * Works out what draws left, for up to `ms`.
     * @returns {boolean} whether some is left
     */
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
    /**
     * Where a note's text stands: "read", "pending" (not answered yet), "large" (over
     * `MAX_READ_BYTES`, never read) or "failed" (it could not be read).
     */
    status(note) {
      const found = known.get(note.file);
      if (found?.at !== note.at) return "pending";
      if (found.text !== undefined) return "read";
      return found.large ? "large" : "failed";
    },
    /** A note's text as read at its time; nothing while it is not, or when it can't be read. */
    cached: (note) =>
      known.get(note.file)?.at === note.at ? known.get(note.file).text : undefined,
    /** A note's text, read through the catalogue's queue and kept there. */
    text: (note) => want(note),
  };
}

/**
 * Which repository a folder's store belongs to, the same from every worktree of it: the store's
 * name, which lives in the repository's common git directory, or the main checkout it is named
 * from. A folder with neither is only itself.
 */
export const repoKeyOf = (ensured, follow) =>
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
 * @param {{ spaces?: any[], panes?: any[], focused?: any, notesOn?: string | null }} [world]
 */
export function followOf({ spaces = [], panes = [], focused, notesOn = null } = {}) {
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
  const outside = away ? away.split("/")[0] : null;
  const at = outside || space?.machine || null;
  const machine = at === notesOn ? null : (at ?? "this computer");
  return { cwd, machine, space: space?.id ?? null, ...(notesOn ? { notesOn } : {}) };
}

/** What the tab follows, as one string a change can be seen in. */
export const followKey = (follow) =>
  `${follow.machine ? `${follow.machine}:` : ""}${follow.cwd ?? ""}`;

/**
 * The Notes tab's state over a `Host` (see gather.js): one link per folder, one list per load, and
 * the times the session first saw each repository, which is what the badge counts from.
 * @param env The environment the plugin runs with: `XDG_DATA_HOME`, `CLAUDE_CONFIG_DIR`. Asked
 *   when a load runs, so a mod can read what the shell has rather than a guess.
 * @param artifactsDir Optional resolver for the active Antigravity conversation's brain directory.
 */
export function createNotes({
  host,
  home,
  env = async () => ({}),
  clock = () => Date.now(),
  artifactsDir = () => undefined,
}) {
  const links = createLinks();
  const catalog = createCatalog({ read: (file) => host.read(file), clock });
  /**
   * A repository's first sighting this session, and the last time its tab was opened: notes older
   * than the later of the two are no news. By repository (`repoKeyOf`), not by folder, so every
   * worktree of it counts the same notes, and opening one settles it for all of them.
   */
  const baselines = new Map();
  /** The folders that were opened, and when: the store they lead to may not be named yet. */
  const openedAt = new Map();
  let snapshot = null;
  /** The folder the last load was asked for: an answer to an older ask is not what is shown. */
  let wanted = null;

  const seen = (repo) => {
    if (!baselines.has(repo)) baselines.set(repo, clock());
    return baselines.get(repo);
  };

  /** What the list says about the link: the plugin's words, less the command Herdr does not have. */
  const linkWords = (ensured) =>
    ensured.state === "busy"
      ? "Another session is setting up this repository's store. Open Notes again in a moment."
      : linkNotice(ensured);

  // What Claude Code's settings say about its memory folder, from the most particular file first:
  // Claude Code resolves the setting where the session runs, and Herdr shows a repository, not a session.
  const memorySetting = async (paths) => {
    for (const path of paths.filter(Boolean)) {
      const text = await host.read(path).catch(() => undefined);
      if (!text) continue;
      try {
        const value = JSON.parse(text)?.autoMemoryDirectory;
        if (typeof value === "string" && value.trim()) return value.trim();
      } catch {
        // A settings file that is not JSON names no memory folder.
      }
    }
    return undefined;
  };

  const memoryOf = async (environment, root) => {
    const own = environment.HOME ?? home;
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
   * @param fresh Ask about the link now, whatever the back-off says: the tab was opened.
   */
  async function load(follow, { fresh = false } = {}) {
    const key = followKey(follow);
    wanted = key;
    /** The snapshot's place for this ask, unless a later ask has taken it. */
    const shown = (value) => {
      if (wanted === key) snapshot = value;
      return value;
    };
    const base = {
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
      ensure: (cwd) => ensureAt(host, cwd, storeRoot(environment)),
      clock,
      fresh,
    });
    const memory = await memoryOf(environment, ensured.root ?? follow.cwd);
    const agyId = artifactsDir();
    let agyDir;
    if (agyId && home) {
      for (const base of [
        `${home}/.gemini/antigravity-cli/brain/${agyId}`,
        `${home}/.gemini/antigravity/brain/${agyId}`,
      ]) {
        const at = await host.stat(base).catch(() => undefined);
        if (at?.kind === "dir") {
          agyDir = base;
          break;
        }
      }
    }
    const shelf = await shelfOf(host, ensured);
    // The store listed whole in one go where the host can: a folder at a time is a process each.
    const tree =
      shelf && host.tree
        ? await host.tree(shelf, WALK_LIMITS.depth + 1).catch(() => undefined)
        : undefined;
    // The walk counts a folder it can't list as empty. For the store's own folder, or one whose
    // notes are shown, that would drop them without a word: kept here, it fails the load instead.
    const failed = new Map();
    const list = (folder) => {
      const listed = tree?.get(folder);
      if (listed) return Promise.resolve(listed);
      return host.list(folder).catch((e) => {
        failed.set(folder, e);
        throw e;
      });
    };
    const { groups, sources } = typed(await loadGroups({ ...host, list }, ensured, memory, agyDir));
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
    const news = written(groups, since);
    return shown({
      ...base,
      repo,
      root: ensured.root,
      // The repository's own name, the same from every worktree: its main checkout's folder.
      repoName: baseName(ensured.main ?? follow.cwd),
      place: placeOf(ensured),
      notice: linkWords(ensured),
      groups,
      sources,
      shelf,
      memory,
      badge: news.length,
      newest: news[0],
      rev: revisionOf({ ...base, place: placeOf(ensured), notice: linkWords(ensured), groups }),
    });
  }

  return {
    load,
    /** The last snapshot, or nothing before the first load. */
    snapshot: () => snapshot,
    /**
     * The tab is open on `follow`'s folder, now: what is there is read, not news. Its repository is
     * settled for every worktree of it, and the count drawn for this folder goes at once.
     * @returns Whether a count that was drawn was cleared.
     */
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
    /**
     * The catalogue: every note's type and title, read once for each time it is written. A list
     * calls `entry(note)` while it draws and `fill(notes)` to have what is missing read.
     */
    catalog,
    /** What the catalogue says of a note of the last snapshot (`createCatalog().entry`). */
    entry: (note) => catalog.entry(note, snapshot?.sources),
    /** A note's text for the reader: its words, or why it is not read here. */
    read: (note) => readBody(host, note, { raw: true }),
    /**
     * One bounded look at a note's own file, for a reader whose store is not followed: "gone" only
     * when nothing is there, its words when they can be read, why not when it can't be read, and nothing when it can't be told.
     */
    look: async (note) => {
      const at = await host.stat(note.file).catch(() => null);
      if (at === undefined) return "gone";
      if (at?.kind !== "file") return undefined;
      return readBody(host, note, { raw: true });
    },
    /** Hands a note to an app: your editor for a note, the browser for an HTML one. */
    hand: (note, way) => handNote(host, note, way),
  };
}
