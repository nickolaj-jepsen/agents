// The Notes tab's own steps, over the notes plugin's lib beside this file: the folder a space
// follows, the store that folder gets (the plugin's own script, with its safeguards), what the
// store holds, a search over it, and the session's badge for notes written since the repository
// was first seen.
import { clean } from "@agents/notes/clean.ts";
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
import { storeRoot } from "@agents/notes/store.ts";

/** Files whose text a search reads: a store can hold thousands, and each read is a file. */
export const MAX_SCAN = 300;
/** Characters of a matching line a result shows. */
const SNIPPET = 140;
/** A note's text as the reader shows it, whatever it holds: its path below its group's folder. */
export const pathOf = (groups, note) => {
  const group = groups.find((g) => g.notes.some((n) => n.id === note.id));
  return group && group.label !== LOOSE ? `${group.label}/${note.name}` : note.name;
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
        group.notes.map((note) => [note.id, note.at]),
      ]),
      snapshot.place,
      snapshot.notice,
      snapshot.unsupported,
    ]),
  );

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
 * on another machine is a place they are not.
 */
export function followOf({ spaces = [], panes = [], focused } = {}) {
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
  return { cwd, machine: outside || space?.machine || null, space: space?.id ?? null };
}

/** What the tab follows, as one string a change can be seen in. */
export const followKey = (follow) =>
  `${follow.machine ? `${follow.machine}:` : ""}${follow.cwd ?? ""}`;

/**
 * The line of `text` around a match at `at`, cut to `SNIPPET` characters with the match in view.
 */
function snippetOf(text, at, length) {
  const start = text.lastIndexOf("\n", at) + 1;
  const end = text.indexOf("\n", at + length);
  const line = clean(text.slice(start, end < 0 ? undefined : end));
  const row = line.trim();
  if (row.length <= SNIPPET) return row;
  // The match's place in the row as it is drawn: the indent `trim()` took off is not a column.
  const match = Math.max(0, at - start - (line.length - line.trimStart().length));
  const from = Math.max(0, match - Math.floor((SNIPPET - length) / 2));
  return `${from > 0 ? "…" : ""}${row.slice(from, from + SNIPPET)}${
    from + SNIPPET < row.length ? "…" : ""
  }`;
}

/**
 * The notes whose path or text holds `query`, in the order they are listed. A path is matched
 * without reading the note; a note's text is read only until `maxScan` of them have been, and one
 * over `MAX_READ_BYTES` is not read at all (the reader does not read it either).
 * @param read A note's text as a string, or nothing when it cannot be read.
 */
export async function searchNotes({ groups, query, read, maxScan = MAX_SCAN }) {
  const needle = query.trim().toLowerCase();
  if (!needle) return { hits: [], scanned: 0, held: false };
  const hits = [];
  let scanned = 0;
  let held = false;
  for (const group of groups) {
    for (const note of group.notes) {
      const path = group.label === LOOSE ? note.name : `${group.label}/${note.name}`;
      if (path.toLowerCase().includes(needle)) {
        hits.push({ note, group, path, where: "name" });
        continue;
      }
      if (scanned >= maxScan) {
        held = true;
        continue;
      }
      scanned += 1;
      const text = await read(note).catch(() => undefined);
      if (!text || text.length > MAX_READ_BYTES) continue;
      const at = text.toLowerCase().indexOf(needle);
      if (at >= 0)
        hits.push({
          note,
          group,
          path,
          where: "content",
          snippet: snippetOf(text, at, needle.length),
        });
    }
  }
  return { hits, scanned, held };
}

/**
 * The Notes tab's state over a `Host` (see gather.js): one link per folder, one list per load, and
 * the times the session first saw each repository, which is what the badge counts from.
 * @param env The environment the plugin runs with: `XDG_DATA_HOME`, `CLAUDE_CONFIG_DIR`. Asked
 *   when a load runs, so a mod can read what the shell has rather than a guess.
 */
export function createNotes({ host, home, env = async () => ({}), clock = () => Date.now() }) {
  const links = createLinks();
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
    const configDir =
      absolute(environment.CLAUDE_CONFIG_DIR) ?? (home ? `${home}/.claude` : undefined);
    if (!configDir || !root) return undefined;
    const setting = await memorySetting([
      `${root}/.claude/settings.local.json`,
      `${root}/.claude/settings.json`,
      `${configDir}/settings.json`,
    ]);
    return memoryDirOf({ setting, configDir, home, main: root });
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
      repoName: undefined,
      cwd: follow.cwd,
      machine: follow.machine,
      place: "none",
      notice: undefined,
      unsupported: undefined,
      groups: [],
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
        unsupported: `Notes is local only: ${follow.cwd} is on ${follow.machine}.`,
      });
    // `$XDG_DATA_HOME/agents/store` or `~/.local/share/agents/store`, as the plugin finds it.
    const environment = await env();
    const ensured = await links.get(follow.cwd, {
      ensure: (cwd) => ensureAt(host, cwd, storeRoot(environment)),
      clock,
      fresh,
    });
    const memory = await memoryOf(environment, ensured.root ?? follow.cwd);
    const groups = await loadGroups(host, ensured, memory);
    const shelf = await shelfOf(host, ensured);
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
      // The repository's own name, the same from every worktree: its main checkout's folder.
      repoName: baseName(ensured.main ?? follow.cwd),
      place: placeOf(ensured),
      notice: linkWords(ensured),
      groups,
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
    /** A note's text for the reader: its words, or why it is not read here. */
    read: (note) => readBody(host, note),
    /**
     * One bounded look at a note's own file, for a reader whose store is not followed: "gone" only
     * when nothing is there, its words when they can be read, and nothing when it can't be told.
     */
    look: async (note) => {
      const at = await host.stat(note.file).catch(() => null);
      if (at === undefined) return "gone";
      if (at?.kind !== "file") return undefined;
      const body = await readBody(host, note);
      return "text" in body ? body : undefined;
    },
    /** A note's text for a search: bounded, and nothing for one too large to read. */
    text: async (note) => {
      const text = await host.read(note.file).catch(() => undefined);
      return text !== undefined && text.length <= MAX_READ_BYTES ? text : undefined;
    },
    /** Hands a note to an app: your editor for a note, the browser for an HTML one. */
    hand: (note, way) => handNote(host, note, way),
  };
}
