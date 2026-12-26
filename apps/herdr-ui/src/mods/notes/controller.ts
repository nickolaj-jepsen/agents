// The Notes tab's behaviour, without the drawing: what it follows, when it reads, what it asks for
// again when the store or the folder moves, and what it tells the tab strip. `main.ts` holds the
// view and says where each task runs, so this runs under the specs — a count cleared on opening,
// a search invalidated by a revision, a note read again after it was written.
import type { Way } from "@agents/notes/hand.ts";
import type { Note as ShelfNote } from "@agents/notes/shelf.ts";
import type { NotesShared, NotesShowShared } from "../../shared/bus.ts";
import { SLICE, needleOf, newJob, scanNote, type SearchJob } from "./lists/search.pure.ts";
import { firstTab, slices, type FilesSlice, type TabId, type TabSlices } from "./tabs.ts";
import {
  folderIds,
  forestOf,
  rowIdOf,
  rowsOf,
  stepRow,
  toggleFold,
  type TreeDir,
  type TreeNode,
  type TreeRow,
} from "./tree.ts";
import {
  followKey,
  pathOf,
  type CatalogEntry,
  type CatalogNote,
  type Follow,
  type Group,
  type Note,
  type NoteRef,
  type NotesService,
  type Snapshot,
} from "./work.ts";

export type { Note };

/** How long a load stands before the tab asks again, in case a watch said nothing. */
export const EVERY = 30000;
/** How long a load stands when the store can't be watched (Herdr refuses past 4,096 folders). */
export const POLL = 5000;
/** How long a store Herdr refused to watch is left before Herdr is asked again. */
export const WATCH_AGAIN = 60000;
/**
 * How long a load may run before another load of its folder is let start: well past the link
 * script's 10 s and one listing of a large store.
 */
export const GONE = 30000;

export interface TaskContext {
  notify?: () => void;
  sleep?: (ms: number) => Promise<unknown>;
}

export interface Spawn<C = unknown> {
  (work: (cx?: C) => Promise<void>): unknown;
  copy?: unknown;
}

export interface WatchCall extends PromiseLike<unknown> {
  cancel?: () => void;
}

export type WatchFolder = (dir: string) => WatchCall;

export interface LoadTask {
  key: string;
  at: number;
  copy: unknown;
}

export interface WatchLoop {
  dir: string;
  live: boolean;
  call: WatchCall | null;
}

export interface NotesStore {
  key: string | null;
  at: number;
  loading: LoadTask | null;
  again: string | null;
  feeding: boolean;
  watched: string | null;
  loop: WatchLoop | null;
  refused: string | null;
  refusedAt: number;
  list: TabId | "search";
  shelf: string | null;
  open: boolean;
  error: string | null;
  errorKey: string | null;
  rev: string | null;
}

export interface Said {
  text: string;
  warn: boolean;
}

export interface SearchAsk {
  query: string;
  key: string;
  rev: string | null;
}

export interface PanelState {
  query: string;
  hits: SearchJob<Note, string> | null;
  asked: SearchAsk | null;
  cursor: string | null;
  said: Said | null;
  tab: TabId;
  tabs: TabSlices;
  repo: string | undefined;
  askedAt?: number | null;
}

export interface SearchablePanel {
  query: string;
  hits: { query: string; key: string; rev: string } | null;
  asked?: SearchAsk | null;
  cursor?: string | null;
  said?: Said | null;
}

export interface FilesPanel {
  tabs: { files: FilesSlice };
}

export interface FilesTabPanel extends FilesPanel {
  tab: TabId | string;
  askedAt?: number | null;
}

export interface RevalidatePanel extends SearchablePanel, FilesPanel {
  repo?: string;
}

export interface Following {
  followed: string;
  shown: Snapshot | null;
}

export type EnterResult = boolean | { note: Note };

export interface CreateControllerOptions {
  /** The steps over the notes plugin's lib (`createNotes` in work.ts). */
  notes: () => NotesService;
  /** The folder and machine the tab follows now (`followOf` over Herdr's state). */
  followed: () => Follow;
  /** Whether the panel is open with this tab shown. */
  openTab: () => boolean;
  /** `setShared`, to tell the tab strip what the count is. */
  share: (key: "notes", value: NotesShared) => void;
  /** The time in ms. */
  clock?: () => number;
  /**
   * Called with the load's `spawn` after each load: what the catalogue lacks is read
   * at once, not at the panel's next look.
   */
  loaded?: (spawn: Spawn) => void;
}

export interface Controller {
  load: (spawn: Spawn, fresh?: boolean) => void;
  tick: (spawn: Spawn) => void;
  find: (spawn: Spawn, panel: SearchablePanel) => void;
  revalidate: (spawn: Spawn, panel: RevalidatePanel) => void;
  rows: (panel: FilesPanel) => TreeRow<Note>[];
  takeFilesAsk: (panel: FilesTabPanel, ask: NotesShowShared | null | undefined) => boolean;
  toggle: (panel: FilesPanel, id: string) => boolean;
  clickFolder: (panel: FilesPanel, id: string) => boolean;
  expandAll: (panel: FilesPanel) => void;
  collapseAll: (panel: FilesPanel) => void;
  move: (panel: FilesPanel, by: number) => string | null;
  right: (panel: FilesPanel) => boolean;
  left: (panel: FilesPanel) => boolean;
  enter: (panel: FilesPanel) => EnterResult;
  hand: (spawn: Spawn, panel: { said: Said | null }, note: ShelfNote, way: Way) => void;
  publish: (shown?: string) => void;
  following: () => Following;
  error: () => string | null;
  watch: <C = unknown>(
    spawn: Spawn<C>,
    watchFolder: WatchFolder,
    changed?: (cx: C) => void,
  ) => void;
  closeFeed: () => void;
  abandon: (copy: unknown) => void;
  catalogue: (spawn: Spawn) => void;
  entry: (note: CatalogNote) => CatalogEntry;
  textOf: (note: NoteRef) => string | undefined;
  derive: <T>(note: NoteRef, name: string, fn: (text: string) => T) => T | undefined;
  memo: <T>(name: string, deps: readonly unknown[], fn: () => T) => T | undefined;
  /** How many answers the catalogue has had: what is drawn from it is stale when this moved. */
  version: () => number;
}

const message = (e: unknown): string => {
  if (e && typeof e === "object" && "message" in e) {
    const m = (e as { message?: unknown }).message;
    if (m !== undefined && m !== null) return String(m);
  }
  return String(e);
};

const asTaskContext = (cx: unknown): TaskContext | undefined =>
  cx && typeof cx === "object" ? (cx as TaskContext) : undefined;

/** Every copy of this source version shares one: what was read, and what is being read. */
export const store: NotesStore = {
  key: null, // the folder the snapshot belongs to
  at: 0, // when it was loaded
  loading: null, // the load under way, while one is: `{ key, at, copy }`, its folder, start and copy
  again: null, // the folder asked for again while it was being loaded: loaded once more after
  feeding: false,
  watched: null, // the store's folder, while it is watched
  loop: null, // the one loop that watches it: `{ dir, live, call }`
  refused: null, // the store's folder Herdr would not watch: read every `POLL`, asked again after `WATCH_AGAIN`
  refusedAt: 0, // when it said so
  list: firstTab(), // the list the panel shows: Recent's dot clears only while it is the one
  shelf: null, // the store's folder the last load found
  open: false, // whether the tab was shown a moment ago
  error: null,
  errorKey: null, // the folder `error` is about
  rev: null, // what the header was told last
};

/** What the panel holds besides the store: one person's query, what they are reading and where their keys are. */
export const createPanel = (): PanelState => ({
  query: "",
  hits: null, // the answer drawn, and the query, folder and revision of the store it is about
  asked: null, // the ask on its way
  cursor: null, // the result the keys are on while a search is drawn
  said: null, // { text, warn }: what the last action had to say
  tab: firstTab(), // the list shown
  tabs: slices(), // each list's own folds and selection; Files: `opened` folders, `cursor` row
  repo: undefined, // the repository the folds and the selections were arranged in
});

interface TreeView {
  rows: TreeRow<Note>[];
  forest: TreeDir<Note>[];
  index: Map<string, number>;
}

interface KeptTree extends TreeView {
  groups: readonly Group[];
  opened: readonly string[];
  count: number;
}

/** What the tree is worked out from, kept per panel; `forests` per snapshot's groups. */
const treeKept = new WeakMap<object, KeptTree>();
const forests = new WeakMap<readonly Group[], TreeDir<Note>[]>();
const NO_TREE: TreeView = { rows: [], forest: [], index: new Map() };
/** Files' slice: the folders opened by hand, and the row the keyboard is on. */
const filesOf = (panel: FilesPanel): FilesSlice => panel.tabs.files;

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * The tab's steps.
 *
 * Every step that runs a task takes the `spawn` to run it on: the copy that called it, which is
 * also the copy to redraw when the task is done. Nothing here holds a context of its own.
 */
export function createController({
  notes,
  followed,
  openTab,
  share,
  clock = () => Date.now(),
  loaded = () => {},
}: CreateControllerOptions): Controller {
  /** The followed folder, and the list it was given for it, or nothing while it has none. */
  const following = (): Following => {
    const key = followKey(followed());
    const snapshot = notes().snapshot();
    return { followed: key, shown: snapshot?.key === key ? snapshot : null };
  };

  /**
   * Tells the header what the count is, and the tab what the list holds, when either changed.
   * @param shown The folder the tab follows: a snapshot of another one is not its count, and while
   *   the next store is being read the header says nothing rather than the last one's number.
   */
  function publish(shown?: string): void {
    const snapshot = notes().snapshot();
    const current = shown === undefined || snapshot?.key === shown ? snapshot : undefined;
    const value: NotesShared = {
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
  function load(spawn: Spawn, fresh = false): void {
    const follow = followed();
    const key = followKey(follow);
    // A note written while the store is listed may be missing from what that listing returns.
    if (store.loading?.key === key && clock() - store.loading.at < GONE) {
      store.again = key;
      return;
    }
    // A load older than `GONE` is taken to have ended unseen: Herdr cancels a task with the copy it
    // ran on, and its `finally` never runs. Left standing, it would hold the folder for good.
    const mine: LoadTask = { key, at: clock(), copy: spawn.copy ?? null };
    store.loading = mine;
    store.again = null;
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
        store.errorKey = key;
        store.at = clock();
      } finally {
        // A load a later one took over from ends quietly: the folder is that one's now.
        const current = store.loading === mine;
        if (current) store.loading = null;
        publish(key);
        loaded(spawn);
        if (current && store.again === key) {
          store.again = null;
          load(spawn);
        }
      }
    });
  }

  /**
   * A copy went, and Herdr cancels its tasks: a load running on it will never say it ended, so the
   * next look starts another rather than waiting `GONE` for it.
   */
  function abandon(copy: unknown): void {
    if (copy && store.loading?.copy === copy) store.loading = null;
  }

  /** Why the followed folder's last read failed, or null: another folder's reason is not its. */
  const error = (): string | null =>
    store.error && store.errorKey === followKey(followed()) ? store.error : null;

  /** One look at what is followed: noticed a switch, a store to watch, or a load gone stale. */
  function tick(spawn: Spawn): void {
    const follow = followed();
    const key = followKey(follow);
    const open = openTab();
    // Reading is what settles the count: only a note written from now on is news. Its clearing is
    // published in this same look, so the tab strip does not wait for the next load.
    // The dot is on Recent: the tab counts as read while Recent is the list shown.
    if (open && store.list === "recent") notes().opened(follow);
    // A tab that has just been shown asks about the link at once: another session may have been
    // setting the store up, and said so, since the last look.
    if (open && !store.open) load(spawn, true);
    store.open = open;
    // The count belongs to the folder the tab follows, whether or not that one can be read.
    publish(key);
    const every = store.refused && store.refused === store.shelf ? POLL : EVERY;
    if (key !== store.key || clock() - store.at > every) load(spawn);
  }

  /**
   * Watches the store the last load found, so a note an agent writes shows up as it is written.
   * One Herdr refuses (a store past 4,096 folders) is read every `POLL` by `tick`, and asked again
   * after `WATCH_AGAIN`: a store that shrank is watched from then on.
   * @param watchFolder Herdr's: resolves when the folder changed, rejects when it can't be watched.
   * @param changed Called with the task's context after each change, to look again at once.
   */
  function watch<C = unknown>(
    spawn: Spawn<C>,
    watchFolder: WatchFolder,
    changed?: (cx: C) => void,
  ): void {
    const dir = store.shelf;
    if (!dir) {
      store.watched = null;
      stopWatch();
      return;
    }
    if (store.watched === dir) return;
    // One loop at a time: the one for a store the tab left ends, and its pending watch is let go.
    stopWatch();
    store.watched = null;
    if (store.refused === dir && clock() - store.refusedAt < WATCH_AGAIN) return;
    store.watched = dir;
    // Asked, and not refused yet: read at the usual pace until Herdr says no.
    if (store.refused === dir) store.refused = null;
    const loop: WatchLoop = { dir, live: true, call: null };
    store.loop = loop;
    spawn(async (cx) => {
      try {
        let first = true;
        while (loop.live) {
          const change = (loop.call = watchFolder(dir));
          // What was written between the last listing and the watch's start is listed now.
          if (first) {
            first = false;
            store.at = 0;
            changed?.(cx as C);
          }
          await change;
          if (!loop.live) return;
          store.at = 0;
          changed?.(cx as C);
        }
      } catch (err) {
        void err;
        if (loop.live && store.watched === dir) {
          store.watched = null;
          store.refused = dir;
          store.refusedAt = clock();
        }
      } finally {
        loop.live = false;
        if (store.loop === loop) store.loop = null;
      }
    });
  }

  /** The feed copy went (a layout change): its tasks end with it, and the next feed starts from nothing. */
  function closeFeed(): void {
    stopWatch();
    store.watched = null;
    store.feeding = false;
  }

  /** Ends the watch loop, if there is one, and lets go of the folder Herdr is watching for it. */
  function stopWatch(): void {
    const loop = store.loop;
    store.loop = null;
    if (!loop) return;
    loop.live = false;
    loop.call?.cancel?.();
  }

  /**
   * Has the catalogue read what it has not of the shown store: titles come in as the reads answer,
   * and a list is drawn by file name until then.
   */
  function catalogue(spawn: Spawn): void {
    const { shown } = following();
    if (!shown) return;
    const started = notes().catalog.fill(shown.groups.flatMap((group) => group.notes));
    if (started) spawn(() => started);
  }

  /** What the catalogue says of a note now: its type and title, or its file name while unread. */
  const entry = (note: CatalogNote): CatalogEntry => notes().entry(note);

  /**
   * A note's text as the catalogue read it (within `MAX_READ_BYTES`), for a list that needs more
   * than its title, such as a plan's `PROGRESS.md`: nothing until `catalogue` has read it, and the
   * panel redraws when it has.
   */
  const textOf = (note: NoteRef): string | undefined => notes().catalog.cached(note);
  /** What is worked out of a note's text, once per file, time and name (`createCatalog().derive`). */
  const derive = <T>(note: NoteRef, name: string, fn: (text: string) => T): T | undefined =>
    notes().catalog.derive(note, name, fn);
  /** A list's groups, once per store and what the catalogue knows (`createCatalog().memo`). */
  const memo = <T>(name: string, deps: readonly unknown[], fn: () => T): T | undefined =>
    notes().catalog.memo(name, deps, fn);

  /** Whether an answer for `asked` is still the one this tab would ask for. */
  function stillAsked(panel: SearchablePanel, asked: SearchAsk): boolean {
    if (panel.query !== asked.query) return false;
    const { followed: key, shown } = following();
    return key === asked.key && shown?.key === asked.key && shown.rev === asked.rev;
  }

  /** Whether what is drawn is this query's answer, from this folder and this revision of its store. */
  function answered(panel: SearchablePanel, asked: SearchAsk): boolean {
    const { followed: key, shown } = following();
    return Boolean(
      panel.hits &&
      panel.hits.query === asked.query &&
      panel.hits.key === key &&
      panel.hits.rev === shown?.rev,
    );
  }

  /** A job that was dropped: what it left on the panel is gone with it. */
  function end(panel: SearchablePanel, job: SearchJob<Note, string>): void {
    if (panel.hits === job) panel.hits = null;
  }

  /**
   * Searches the followed store. An answer is about one query and one revision of the store: while
   * another one is being typed, or the folder or the store has moved, the answer is dropped rather
   * than drawn — and a newer ask for the same revision wins.
   */
  function find(spawn: Spawn, panel: SearchablePanel): void {
    const query = panel.query;
    panel.said = null;
    const { followed: key, shown } = following();
    if (!query.trim() || !shown) {
      panel.hits = null;
      panel.asked = null;
      return;
    }
    const asked: SearchAsk = { query, key, rev: shown.rev };
    // What is drawn is this answer already, or one for it is on its way.
    if (answered(panel, asked)) return;
    if (panel.asked && stillAsked(panel, panel.asked) && panel.asked.rev === asked.rev) return;
    panel.asked = asked;
    // The job is drawn as it fills; a newer query replaces it and the old one stops at its next slice.
    const job = newJob<Note, string>(query, key, shown.rev);
    panel.hits = job;
    panel.cursor = null;
    spawn(async (cx) => {
      const taskCx = asTaskContext(cx);
      const alive = (): boolean =>
        panel.hits === job && panel.asked === asked && stillAsked(panel, asked);
      const catalog = notes().catalog;
      const needle = needleOf(query);
      const all = shown.groups.flatMap((group) => group.notes);
      job.total = all.length;
      let began = clock();
      const pending: Note[] = [];
      /** Lets Herdr draw, and say whether this job is still the one asked for. */
      const breathe = async (): Promise<boolean> => {
        if (clock() - began < SLICE) return true;
        job.reading = pending.length;
        taskCx?.notify?.();
        await (taskCx?.sleep ? taskCx.sleep(1) : Promise.resolve());
        began = clock();
        return alive();
      };
      const look = (note: Note, status: string): void =>
        scanNote(job, note, {
          needle,
          entry: notes().entry(note),
          text: status === "read" ? catalog.cached(note) : undefined,
          status,
        });
      // What the catalogue has read is searched as it is; the rest is waited for below.
      for (const note of all) {
        const status = catalog.status(note);
        if (status === "pending") pending.push(note);
        else look(note, status);
        if (!(await breathe())) return end(panel, job);
      }
      job.reading = pending.length;
      while (pending.length) {
        const batch = pending.splice(0, 24);
        // Only what the catalogue lacks is read, through its own queue.
        await Promise.all(batch.map((note) => catalog.text(note)));
        if (!alive()) return end(panel, job);
        for (const note of batch) look(note, catalog.status(note));
        job.reading = pending.length;
        taskCx?.notify?.();
        if (!(await breathe())) return end(panel, job);
      }
      if (!alive()) return end(panel, job);
      job.reading = 0;
      job.done = true;
      panel.asked = null;
    });
  }

  /**
   * The panel's own look at its answers: a search and the note being read are about one revision
   * of the store. When the folder or the store moves, the answer is dropped at once and asked for
   * again; nothing from before is drawn, and no row from before can be pressed.
   */
  function revalidate(spawn: Spawn, panel: RevalidatePanel): void {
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
      const asked: SearchAsk = { query: panel.query, key, rev };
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
    const cursor = filesOf(panel).cursor;
    if (cursor && shown && !rowOf(panel, cursor)) filesOf(panel).cursor = null;
  }

  /**
   * The rows the tree puts on screen: the whole tree as the person arranged it. Worked out again
   * only when the snapshot or the folders open change, never for the cursor's move or a redraw.
   */
  function rows(panel: FilesPanel): TreeRow<Note>[] {
    return tree(panel).rows;
  }

  function tree(panel: FilesPanel): TreeView {
    const { shown } = following();
    if (!shown) return NO_TREE;
    const { opened } = filesOf(panel);
    const kept = treeKept.get(panel);
    if (
      kept &&
      kept.groups === shown.groups &&
      kept.opened === opened &&
      kept.count === opened.length
    )
      return kept;
    let forest = forests.get(shown.groups);
    if (!forest) {
      forest = forestOf(shown.groups);
      forests.set(shown.groups, forest);
    }
    const list = rowsOf(forest, { state: filesOf(panel), flat: true });
    const made: KeptTree = {
      groups: shown.groups,
      opened,
      count: opened.length,
      forest,
      rows: list,
      index: new Map(list.map((row, at) => [row.id, at])),
    };
    treeKept.set(panel, made);
    return made;
  }

  /** The row with this id, from the kept tree. */
  function rowOf(panel: FilesPanel, id: string): TreeRow<Note> | undefined {
    const { rows: list, index } = tree(panel);
    const at = index.get(id);
    return at === undefined ? undefined : list[at];
  }

  /**
   * Shows a note in Files: that tab, the folders above it open, the keys on its row. The reader's
   * window can't reach the panel, so it leaves `{ id, n }` in `shared("notes.show")` and the panel
   * takes each `n` once. Module state is not shared between the copies of the mod.
   * @returns whether the panel had a request.
   */
  function takeFilesAsk(panel: FilesTabPanel, ask: NotesShowShared | null | undefined): boolean {
    if (!ask || ask.n === panel.askedAt) return false;
    panel.askedAt = ask.n;
    const note = { id: ask.id };
    const { shown } = following();
    if (!shown) return false;
    const files = filesOf(panel);
    const listed = shown.groups.flatMap((group) => group.notes).find((n) => n.id === note.id);
    if (!listed) return false;
    const id = rowIdOf(shown.groups, listed);
    const above: string[] = [];
    const climb = (n: TreeNode<Note>): boolean => {
      if (n.kind !== "dir") return false;
      if (n.children.some((c) => c.id === id || (c.kind === "dir" && climb(c)))) {
        above.push(n.id);
        return true;
      }
      return false;
    };
    for (const top of tree(panel).forest) climb(top);
    files.opened = [...files.opened.filter((open) => !above.includes(open)), ...above];
    files.cursor = id;
    files.scrollTo = id;
    panel.tab = "files";
    return true;
  }

  /** Opens every folder in the tree, from the roots down; the way back from a deep walk. */
  function expandAll(panel: FilesPanel): void {
    const { shown } = following();
    filesOf(panel).opened = shown ? folderIds(tree(panel).forest) : [];
  }

  /** Closes every folder: the roots and their counts, as a repository is first drawn. */
  function collapseAll(panel: FilesPanel): void {
    filesOf(panel).opened = [];
  }

  /** Opens a folder, or closes it: a click on a folder's row means this, and so does Enter. */
  function toggle(panel: FilesPanel, id: string): boolean {
    const row = rowOf(panel, id);
    if (!row || row.node.kind !== "dir") return false;
    Object.assign(filesOf(panel), toggleFold(filesOf(panel), row.node));
    return true;
  }

  /** Moves the keyboard `by` rows. */
  function move(panel: FilesPanel, by: number): string | null {
    filesOf(panel).cursor = stepRow(rows(panel), filesOf(panel).cursor, by);
    return filesOf(panel).cursor;
  }

  /** Right: opens the folder the keys are on, else steps into it — the row of its first child. */
  function right(panel: FilesPanel): boolean {
    const visible = rows(panel);
    const at = visible.findIndex((row) => row.id === filesOf(panel).cursor);
    if (at < 0) return false;
    const row = visible[at];
    if (!row || row.node.kind !== "dir") return false;
    if (!row.open) {
      Object.assign(filesOf(panel), toggleFold(filesOf(panel), row.node));
      return true;
    }
    const child = visible[at + 1];
    if (child && child.parent === row.id) filesOf(panel).cursor = child.id;
    return true;
  }

  /** Left: closes the open folder the keys are on, else steps to the folder that holds the row. */
  function left(panel: FilesPanel): boolean {
    const visible = rows(panel);
    const at = visible.findIndex((row) => row.id === filesOf(panel).cursor);
    if (at < 0) return false;
    const row = visible[at];
    if (!row) return false;
    if (row.node.kind === "dir" && row.open) {
      Object.assign(filesOf(panel), toggleFold(filesOf(panel), row.node));
      return true;
    }
    if (row.parent) {
      filesOf(panel).cursor = row.parent;
      return true;
    }
    return false;
  }

  /** A click on a folder's row: the keys go to it, and it opens or closes. */
  function clickFolder(panel: FilesPanel, id: string): boolean {
    const row = rowOf(panel, id);
    if (!row || row.node.kind !== "dir") return false;
    filesOf(panel).cursor = row.id;
    return toggle(panel, row.id);
  }

  /**
   * Enter: a folder opens or closes — a search's folder is open already, so this steps into it —
   * and a note is handed back, `{ note }`, for the caller to open in the reader. With no row under
   * the keys, the first one is meant. False when there is no row.
   */
  function enter(panel: FilesPanel): EnterResult {
    const visible = rows(panel);
    const row =
      visible.find((candidate) => candidate.id === filesOf(panel).cursor) ??
      visible.find((candidate) => candidate.node.kind === "file") ??
      visible[0];
    if (!row) return false;
    filesOf(panel).cursor = row.id;
    if (row.node.kind === "dir") return clickFolder(panel, row.id);
    return { note: row.node.note };
  }

  /** Hands a note to your editor, or an HTML note to the browser, through `open.json`. */
  function hand(spawn: Spawn, panel: { said: Said | null }, note: ShelfNote, way: Way): void {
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
    rows,
    takeFilesAsk,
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
    error,
    watch,
    closeFeed,
    abandon,
    catalogue,
    entry,
    textOf,
    derive,
    memo,
    version: () => notes().catalog.version(),
  };
}
