// The Notes tab's behaviour, without the drawing: what it follows, when it reads, what it asks for
// again when the store or the folder moves, and what it tells the tab strip. `main.js` holds the
// view and says where each task runs, so this runs under the specs — a count cleared on opening,
// a search invalidated by a revision, a note read again after it was written.
import { followKey, pathOf, searchNotes } from "./work.js";
import { searchState } from "./present.js";
import { folderIds, forestOf, keptIds, rowIdOf, rowsOf, stepRow, toggleFold } from "./tree.js";
import { firstTab, slices } from "./tabs.js";

/** A note as the notes plugin's shelf lists it. */
/** @typedef {{ id: string, name: string, file: string, kind: "markdown" | "html", at: number }} Note */

/** How long a load stands before the tab asks again, in case a watch said nothing. */
export const EVERY = 30000;

const message = (e) => String(e?.message ?? e);

/** Every copy of this source version shares one: what was read, and what is being read. */
export const store = {
  key: null, // the folder the snapshot belongs to
  at: 0, // when it was loaded
  loading: null, // the folder being loaded, while one is
  feeding: false,
  watched: null, // the store's folder, while it is watched
  shelf: null, // the store's folder the last load found
  open: false, // whether the tab was shown a moment ago
  error: null,
  rev: null, // what the header was told last
};

/** What the panel holds besides the store: one person's query, what they are reading and where their keys are. */
export const createPanel = () => ({
  query: "",
  hits: null, // the answer drawn, and the query, folder and revision of the store it is about
  asked: null, // the ask on its way
  reader: null, // the note read in place, and what became of reading it
  said: null, // { text, warn }: what the last action had to say
  tab: firstTab(), // the list shown
  tabs: slices(), // each list's own folds and selection; Files: `opened` folders, `cursor` row
  repo: undefined, // the repository the folds and the selections were arranged in
});

/** The note read in the floating window: one for every copy, since the window is one. */
export const floating = { reader: null, overlay: null };

/** Files' slice: the folders opened by hand, and the row the keyboard is on. */
const filesOf = (panel) => panel.tabs.files;

function hash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * The tab's steps.
 * @param notes The steps over the notes plugin's lib (`createNotes` in work.js).
 * @param followed The folder and machine the tab follows now (`followOf` over Herdr's state).
 * @param openTab Whether the panel is open with this tab shown.
 * @param share `setShared`, to tell the tab strip what the count is.
 * @param clock The time in ms.
 *
 * Every step that runs a task takes the `spawn` to run it on: the copy that called it, which is
 * also the copy to redraw when the task is done. Nothing here holds a context of its own.
 */
export function createController({ notes, followed, openTab, share, clock = () => Date.now() }) {
  /** The followed folder, and the list it was given for it, or nothing while it has none. */
  const following = () => {
    const key = followKey(followed());
    const snapshot = notes().snapshot();
    return { followed: key, shown: snapshot?.key === key ? snapshot : null };
  };

  /**
   * Tells the header what the count is, and the tab what the list holds, when either changed.
   * @param shown The folder the tab follows: a snapshot of another one is not its count, and while
   *   the next store is being read the header says nothing rather than the last one's number.
   */
  function publish(shown) {
    const snapshot = notes().snapshot();
    const current = shown === undefined || snapshot?.key === shown ? snapshot : undefined;
    const value = {
      key: current ? current.key : (shown ?? null),
      badge: current?.badge ?? 0,
      newest: current?.newest ? pathOf(current.groups, current.newest) : null,
      // What the panel draws, and which list its search answers are about: a note written or
      // removed reaches it too, not only the count.
      rev: current?.rev ?? "",
    };
    const rev = hash(JSON.stringify(value));
    if (rev === store.rev) return;
    store.rev = rev;
    share("notes", value);
  }

  /**
   * Links the followed folder and lists its store. One load per folder at a time, so a switch to
   * another folder asks for its own instead of waiting for the one that is no longer shown; a load
   * commits only while its folder is still the followed one.
   * @param spawn Runs a task on the copy that called this, and redraws it when the task is done.
   */
  function load(spawn, fresh = false) {
    const follow = followed();
    const key = followKey(follow);
    if (store.loading === key) return;
    store.loading = key;
    spawn(async () => {
      try {
        const snapshot = await notes().load(follow, { fresh });
        // The shown space moved on while the store was read: what came back is not what is drawn.
        if (snapshot.key !== followKey(followed())) return;
        store.key = snapshot.key;
        store.at = clock();
        store.error = null;
        store.shelf = snapshot.shelf ?? null;
      } catch (e) {
        // A failure of a folder the tab has left is not the one being shown's to report.
        if (key !== followKey(followed())) return;
        store.error = message(e);
        store.at = clock();
      } finally {
        if (store.loading === key) store.loading = null;
        publish(key);
      }
    });
  }

  /** One look at what is followed: noticed a switch, a store to watch, or a load gone stale. */
  function tick(spawn) {
    const follow = followed();
    const key = followKey(follow);
    const open = openTab();
    // Reading is what settles the count: only a note written from now on is news. Its clearing is
    // published in this same look, so the tab strip does not wait for the next load.
    if (open) notes().opened(follow);
    // A tab that has just been shown asks about the link at once: another session may have been
    // setting the store up, and said so, since the last look.
    if (open && !store.open) load(spawn, true);
    store.open = open;
    // The count belongs to the folder the tab follows, whether or not that one can be read.
    publish(key);
    if (key !== store.key || clock() - store.at > EVERY) load(spawn);
  }

  /** Whether an answer for `asked` is still the one this tab would ask for. */
  function stillAsked(panel, asked) {
    if (panel.query !== asked.query) return false;
    const { followed: key, shown } = following();
    return key === asked.key && shown?.key === asked.key && shown.rev === asked.rev;
  }

  /** Whether what is drawn is this query's answer, from this folder and this revision of its store. */
  function answered(panel, asked) {
    const { followed: key, shown } = following();
    return Boolean(
      panel.hits &&
      panel.hits.query === asked.query &&
      panel.hits.key === key &&
      panel.hits.rev === shown?.rev,
    );
  }

  /**
   * Searches the followed store. An answer is about one query and one revision of the store: while
   * another one is being typed, or the folder or the store has moved, the answer is dropped rather
   * than drawn — and a newer ask for the same revision wins.
   */
  function find(spawn, panel) {
    const query = panel.query;
    panel.said = null;
    const { followed: key, shown } = following();
    if (!query.trim() || !shown) {
      panel.hits = null;
      panel.asked = null;
      return;
    }
    const asked = { query, key, rev: shown.rev };
    // What is drawn is this answer already, or one for it is on its way.
    if (answered(panel, asked)) return;
    if (panel.asked && stillAsked(panel, panel.asked) && panel.asked.rev === asked.rev) return;
    panel.asked = asked;
    spawn(async () => {
      const found = await searchNotes({
        groups: shown.groups,
        query,
        read: (note) => notes().text(note),
      });
      // Superseded while it ran, or the store or the folder moved: this answer is not asked for.
      if (panel.asked !== asked || !stillAsked(panel, asked)) return;
      panel.hits = { ...found, query, key: asked.key, rev: asked.rev };
      panel.asked = null;
    });
  }

  /**
   * The panel's own look at its answers: a search and the note being read are about one revision
   * of the store. When the folder or the store moves, the answer is dropped at once and asked for
   * again; nothing from before is drawn, and no row from before can be pressed.
   */
  function revalidate(spawn, panel) {
    const { followed: key, shown } = following();
    const rev = shown?.rev ?? null;
    // An answer about another folder, or a list that has moved since it was given.
    if (panel.hits && (panel.hits.key !== key || panel.hits.rev !== rev)) {
      panel.hits = null;
      panel.asked = null;
    }
    if (!panel.query.trim()) {
      panel.hits = null;
      panel.asked = null;
    } else {
      const asked = { query: panel.query, key, rev };
      const onItsWay = panel.asked && panel.asked.rev === rev && stillAsked(panel, panel.asked);
      if (!answered(panel, asked) && !onItsWay) find(spawn, panel);
    }
    // The folders folded away and the note the keys are on were arranged in one repository: another
    // one starts with its own list open. A cursor that is no longer in the list goes too.
    if (shown && panel.repo !== shown.repo) {
      panel.repo = shown.repo;
      panel.tabs = slices();
    }
    // A row a fold or a search took away is no place for the keys to stay.
    if (
      filesOf(panel).cursor &&
      shown &&
      !rows(panel).some((row) => row.id === filesOf(panel).cursor)
    )
      filesOf(panel).cursor = null;

    follow(spawn, panel);
  }

  /**
   * Keeps what `holder` reads (the panel, or the floating window) in step with the store: read
   * again when the note was written, dropped when it is gone or belongs to another repository.
   */
  function follow(spawn, holder) {
    const { shown } = following();
    const reader = holder.reader;
    // Nothing read yet, or the list under it is being read: the reader keeps, and draws nothing.
    if (!reader || !shown) return;
    // Another repository, or the note is no longer in this one: what was open is not here.
    if (!belongs(reader, shown)) {
      holder.reader = null;
      return;
    }
    const note = noteIn(shown, reader.note.id);
    // Gone from this repository: the reader closes rather than showing what is no longer there.
    if (!note) {
      holder.reader = null;
      return;
    }
    // Written again, or listed from another folder of this repository: read it again, keeping the
    // words already shown until the new ones are there.
    if (stale(reader, note, shown)) read(spawn, holder, note, { again: true });
  }

  /**
   * Whether the note being read is this repository's, and this note is still here.
   *
   * The reader belongs to the repository it was opened in, not to the folder: every worktree of one
   * repository keeps it. Two repositories hold notes with the same path — `plans/x.md` in both —
   * so the note's id alone would let the one's words be drawn as the other's.
   */
  const belongs = (reader, shown) => Boolean(shown.repo) && reader.repo === shown.repo;

  /** The note a list holds by its id, if it holds one. */
  const noteIn = (shown, id) =>
    shown.groups.flatMap((group) => group.notes).find((note) => note.id === id);

  /** Whether what is read is behind what the list says: written again, or listed from another folder. */
  const stale = (reader, note, shown) =>
    note.at !== reader.note.at || (shown.shelf ?? null) !== (reader.shelf ?? null);

  /**
   * The note to draw in the reader, and the list it is read from — nothing while the next store is
   * read, for another repository, or for a note that is gone. Nothing here changes what is read.
   */
  function readerIn(panel) {
    const reader = panel.reader;
    if (!reader) return null;
    const { shown } = following();
    if (!shown || !belongs(reader, shown)) return null;
    const note = noteIn(shown, reader.note.id);
    return note ? { reader: { ...reader, note }, note, shown } : null;
  }

  /**
   * Reads a note in place; an HTML note is not read here, as in `/notes`.
   *
   * What is read is recorded with the repository it was opened in, the list it was opened from and
   * the time the note was written, and the task that reads it writes only into the record it was
   * started with: a read for an older state of the note, or for one the tab has left, has nowhere
   * to land.
   * @param again Read a note already shown again, after it was written: its words stay until the
   *   new ones are there.
   */
  function read(spawn, panel, note, { again = false } = {}) {
    panel.said = null;
    const { key, shown } = following();
    // The note read is the row the keys are on, so walking on from it reads the next note.
    if (shown && panel.tabs) filesOf(panel).cursor = rowIdOf(shown.groups, note);
    const previous = panel.reader;
    const keeping = again && previous && previous.note.id === note.id && belongs(previous, shown);
    const record = {
      note,
      key, // the folder it was opened from
      repo: shown?.repo, // the repository, which every worktree of it shares
      shelf: shown?.shelf ?? null, // the list it was read from
      body: keeping ? previous.body : undefined,
    };
    panel.reader = record;
    if (note.kind === "html") return;
    spawn(async () => {
      const body = await notes().read(note);
      // Not the record this read was started for any more: another note, another repository, or a
      // newer read of this one — which this one must not overwrite, however late it arrives.
      if (panel.reader !== record) return;
      panel.reader = { ...record, body };
    });
  }

  /**
   * The rows the tree puts on screen: the whole tree as the person arranged it, or — while a search
   * is drawn — its matches with the folders above them, which open for that answer alone.
   */
  function rows(panel) {
    const { shown } = following();
    if (!shown) return [];
    const forest = forestOf(shown.groups);
    const search = searchState(panel, shown);
    if (search.state !== "found") return rowsOf(forest, { state: filesOf(panel) });
    const keep = keptIds(shown.groups, new Set(search.found.hits.map((hit) => hit.note.id)));
    return rowsOf(forest, { keep: (node) => keep.has(node.id) });
  }

  /** Whether the rows on screen are a search's, whose folders are open by the answer. */
  const searching = (panel) => {
    const { shown } = following();
    return Boolean(shown) && searchState(panel, shown).state === "found";
  };

  /** Opens every folder in the tree, from the roots down; the way back from a deep walk. */
  function expandAll(panel) {
    const { shown } = following();
    filesOf(panel).opened = shown ? folderIds(forestOf(shown.groups)) : [];
  }

  /** Closes every folder: the roots and their counts, as a repository is first drawn. */
  function collapseAll(panel) {
    filesOf(panel).opened = [];
  }

  /** Opens a folder, or closes it: a click on a folder's row means this, and so does Enter. */
  function toggle(panel, id) {
    const row = rows(panel).find((candidate) => candidate.id === id);
    if (!row || row.node.kind !== "dir") return false;
    Object.assign(filesOf(panel), toggleFold(filesOf(panel), row.node));
    return true;
  }

  /** Moves the keyboard `by` rows — over notes only when walking on from a note being read. */
  function move(panel, by, filesOnly = false) {
    const visible = rows(panel);
    filesOf(panel).cursor = stepRow(
      filesOnly ? visible.filter((row) => row.node.kind === "file") : visible,
      filesOf(panel).cursor,
      by,
    );
    return filesOf(panel).cursor;
  }

  /** Right: opens the folder the keys are on, else steps into it — the row of its first child. */
  function right(panel) {
    const visible = rows(panel);
    const at = visible.findIndex((row) => row.id === filesOf(panel).cursor);
    if (at < 0) return false;
    const row = visible[at];
    if (row.node.kind !== "dir") return false;
    if (!row.open && !searching(panel)) {
      Object.assign(filesOf(panel), toggleFold(filesOf(panel), row.node));
      return true;
    }
    const child = visible[at + 1];
    if (child && child.parent === row.id) filesOf(panel).cursor = child.id;
    return true;
  }

  /** Left: closes the open folder the keys are on, else steps to the folder that holds the row. */
  function left(panel) {
    const visible = rows(panel);
    const at = visible.findIndex((row) => row.id === filesOf(panel).cursor);
    if (at < 0) return false;
    const row = visible[at];
    if (row.node.kind === "dir" && row.open && !searching(panel)) {
      Object.assign(filesOf(panel), toggleFold(filesOf(panel), row.node));
      return true;
    }
    if (row.parent) {
      filesOf(panel).cursor = row.parent;
      return true;
    }
    return false;
  }

  /**
   * A click on a folder's row: opens or closes it — or, while a search is drawn, where the folders
   * above the matches are open for the answer, steps into it as Enter does there. A click never
   * writes a fold the answer is overriding: the folds someone made stay theirs until it is cleared.
   */
  function clickFolder(panel, id) {
    const row = rows(panel).find((candidate) => candidate.id === id);
    if (!row || row.node.kind !== "dir") return false;
    filesOf(panel).cursor = row.id;
    if (searching(panel)) return right(panel);
    return toggle(panel, row.id);
  }

  /**
   * Enter: a folder opens or closes — a search's folder is open already, so this steps into it —
   * and a note is read. With no row under the keys, the first one is meant.
   */
  function enter(spawn, panel) {
    const visible = rows(panel);
    const row =
      visible.find((candidate) => candidate.id === filesOf(panel).cursor) ??
      visible.find((candidate) => candidate.node.kind === "file") ??
      visible[0];
    if (!row) return false;
    filesOf(panel).cursor = row.id;
    if (row.node.kind === "dir") return clickFolder(panel, row.id);
    read(spawn, panel, row.node.note);
    return true;
  }

  /** Hands a note to your editor, or an HTML note to the browser, through `open.json`. */
  function hand(spawn, panel, note, way) {
    const key = followKey(followed());
    spawn(async () => {
      const handed = await notes().hand(note, way);
      if (followKey(followed()) !== key) return;
      panel.said =
        "problem" in handed
          ? { text: handed.problem, warn: true }
          : { text: `Opened in ${handed.app}.`, warn: false };
    });
  }

  return {
    load,
    tick,
    find,
    revalidate,
    follow,
    read,
    readerIn,
    rows,
    toggle,
    clickFolder,
    expandAll,
    collapseAll,
    move,
    right,
    left,
    enter,
    hand,
    publish,
    following,
  };
}
