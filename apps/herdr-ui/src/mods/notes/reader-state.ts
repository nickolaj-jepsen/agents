// The reader's own state, apart from the panel's: the note the floating window shows, pinned to it.
// The window keeps its note and its words whatever the panel follows and wherever focus goes; it is
// dropped on Close, when that note's file is gone, or when another note replaces it. While the
// note's repository is the one followed, the store's list says when it was written again; otherwise
// a bounded look at that one file does, every `LOOK`. Pure: no Herdr, so a spec drives it.
import type { Body } from "@agents/notes/gather.ts";
import type { Note as ShelfNote } from "@agents/notes/shelf.ts";
import type { NotesReaderShared } from "../../shared/bus.ts";
import type { Said, Spawn } from "./controller.ts";
import { pathOf, type LookResult, type PathGroup } from "./work.ts";

/** How often a note outside the followed store is looked at: one stat and one bounded read. */
export const LOOK = 2000;
/** How long a read or look may go unanswered before it is given up, and the reader goes on. */
export const GIVE_UP = 10_000;

export type ReaderMode = "floating" | "docked";

export interface ReaderContents {
  floating: boolean;
  docked: boolean;
}

export interface WindowSize {
  width: number;
  height: number;
}

export interface ReaderNote extends ShelfNote {
  path?: string;
  type?: string;
}

export interface ReaderGroup<N extends ReaderNote = ReaderNote> extends PathGroup<N> {
  notes: readonly N[];
  artefacts?: number;
  isMemory?: boolean;
  isArtifact?: boolean;
}

export interface ReaderShown<N extends ReaderNote = ReaderNote> {
  repo?: string | null;
  groups: readonly ReaderGroup<N>[];
  root?: string | null;
  shelf?: string | null;
  memory?: string | null;
}

export interface ReaderRecord<N extends ReaderNote = ReaderNote> {
  note: N;
  path: string;
  repo: string | null;
  groups: readonly ReaderGroup<N>[];
  root: string | null;
  shelf: string | null;
  memory: string | null;
  body: Body | undefined;
  version: number;
  busy: boolean;
  busyAt: number;
  seq: number;
  failures: number;
  lookedAt: number;
  retryAt: number;
  /** Section index to scroll back to after moving between floating and docked (`dock.ts`). */
  restore?: number | null;
  /** One-shot notice carried from a dock that auto-floated (`dock.ts`, `window.ts`). */
  notice?: Said | null;
}

export interface ReaderHolder<N extends ReaderNote = ReaderNote> {
  reader: ReaderRecord<N> | null;
}

export interface FloatingState extends ReaderHolder {
  /** The overlay's id, the app window's size it was placed for, and the panel's width then. */
  id: string | null;
  placed: WindowSize | null;
  panel: number | null;
  /** The mode the note is drawn in: `place.mode` is the one asked for, which a dock that can't open leaves unmet. */
  drawn: ReaderMode | null;
}

export interface ReaderPlace {
  mode: ReaderMode;
  width: number | null;
  save: (() => void) | null;
}

export interface ReaderMarks {
  file: string | null;
  needle: string;
  scrolled: boolean;
}

export interface ReaderNotes<N extends ReaderNote = ReaderNote> {
  read: (note: N) => Promise<Body>;
  look: (note: N) => Promise<LookResult>;
}

export interface ReaderFollowing<N extends ReaderNote = ReaderNote> {
  followed?: string;
  shown: ReaderShown<N> | null;
}

export interface CreateReaderOptions<N extends ReaderNote = ReaderNote> {
  /** The steps over the notes plugin's lib (`createNotes` in work.ts): `read`, `look`. */
  notes: () => ReaderNotes<N>;
  /** The followed folder and the list shown for it (the controller's `following`). */
  following: () => ReaderFollowing<N>;
  /** The time in ms. */
  clock?: () => number;
  /**
   * Works out what a draw of `record` will need, outside the draw: with no text when
   * it opens or its list changes, then with its text in the task that read it.
   */
  prepare?: (record: ReaderRecord<N>, text?: string, raw?: string) => void;
}

export interface ReaderState<N extends ReaderNote = ReaderNote> {
  open: (spawn: Spawn, holder: ReaderHolder<N>, note: N) => ReaderRecord<N>;
  watch: (spawn: Spawn, holder: ReaderHolder<N>) => void;
  drop: (holder: ReaderHolder<N>, record: ReaderRecord<N> | null | undefined) => void;
}

/**
 * The note read in the floating window: one for every copy, since the window is one.
 * `reader`: `{ note, path, repo, groups, root, shelf, body, version, busy, lookedAt, retryAt }`, or null; `groups`
 * is the list the note was opened from, for the contents panel's sibling notes: the window can't ask
 * the panel, whose folder may be another by then.
 */
export const floating: FloatingState = {
  reader: null,
  id: null,
  placed: null,
  panel: null,
  drawn: null,
};

/**
 * Whether the contents panel is open, kept for each mode of the reader apart: open when floating,
 * closed when docked (item 8), until the person changes it. Shared by every copy.
 */
export const contents: ReaderContents = { floating: true, docked: false };

/**
 * Where the one reader is: `mode` is "floating" (a window) or "docked" (the layout's block), the
 * one used last, floating the first time; `width` is the dock's width as the person dragged it, or
 * null. `save` is what keeps the state across a restart (main.ts wires it to Herdr's `setShared`).
 */
export const place: ReaderPlace = { mode: "floating", width: null, save: null };

/** What lasts: the mode, each mode's contents state and the dock's width. */
export const snapshotState = (): NotesReaderShared => ({
  mode: place.mode,
  contents: { ...contents },
  width: place.width,
});

/** Takes back what `snapshotState` made, ignoring any part that isn't what it should be. */
export function restoreState(value: unknown): void {
  if (!value || typeof value !== "object") return;
  const raw = value as Record<string, unknown>;
  if (raw.mode === "floating" || raw.mode === "docked") place.mode = raw.mode;
  const rawContents =
    raw.contents && typeof raw.contents === "object"
      ? (raw.contents as Record<string, unknown>)
      : undefined;
  for (const key of ["floating", "docked"] as const) {
    const entry = rawContents?.[key];
    if (typeof entry === "boolean") contents[key] = entry;
  }
  if (typeof raw.width === "number" && Number.isFinite(raw.width) && raw.width > 0) {
    place.width = raw.width;
  }
}

/** Moves the reader to `mode` and keeps it. */
export const setMode = (mode: ReaderMode): void => {
  place.mode = mode;
  floating.drawn = mode;
  place.save?.();
};

/** Opens or closes the contents panel of `mode`. */
export const toggleContents = (mode: ReaderMode): boolean => {
  contents[mode] = !contents[mode];
  place.save?.();
  return contents[mode];
};

/**
 * The reader's steps.
 */
export function createReader<N extends ReaderNote = ReaderNote>({
  notes,
  following,
  clock = () => Date.now(),
  prepare = () => {},
}: CreateReaderOptions<N>): ReaderState<N> {
  /** Records a new body; `version` is what a window compares to know it has to redraw. */
  const set = (record: ReaderRecord<N>, body: Body): void => {
    if ("text" in body) prepare(record, body.text, body.raw);
    record.body = body;
    record.version++;
  };

  /**
   * Starts a read or look of `record`: false while one is out. The answer of one that was given up
   * is `stale`, and changes nothing.
   */
  function begin(record: ReaderRecord<N>): number {
    record.busy = true;
    record.busyAt = clock();
    return ++record.seq;
  }
  const stale = (holder: ReaderHolder<N>, record: ReaderRecord<N>, token: number): boolean =>
    holder.reader !== record || record.seq !== token;
  const done = (record: ReaderRecord<N>, token: number): void => {
    if (record.seq === token) record.busy = false;
  };

  /**
   * A read or look that could not tell the note's words. The old words stay through the first; the
   * second says why instead, and it is tried again every `LOOK` either way.
   */
  function failed(record: ReaderRecord<N>, why: string): void {
    record.retryAt = clock() + LOOK;
    if (++record.failures < 2) return;
    if (record.body && "problem" in record.body && record.body.problem === why) return;
    set(record, { problem: why });
  }
  const healthy = (record: ReaderRecord<N>): void => {
    record.failures = 0;
  };

  /** Reads `note` into `record`. A failure after words were shown keeps them, and is tried again. */
  function fetch(spawn: Spawn, holder: ReaderHolder<N>, record: ReaderRecord<N>, note: N): void {
    const token = begin(record);
    spawn(async () => {
      try {
        const body = await notes().read(note);
        if (stale(holder, record, token)) return;
        if ("problem" in body && record.body && "text" in record.body) {
          failed(record, body.problem);
          return;
        }
        // A note that is read again: the words replace what said it could not be.
        if ("problem" in body) record.retryAt = clock() + LOOK;
        else healthy(record);
        record.note = note;
        set(record, body);
      } finally {
        done(record, token);
      }
    });
  }

  /** The bounded look at the note's own file: gone closes it, new words are drawn. */
  function look(spawn: Spawn, holder: ReaderHolder<N>, record: ReaderRecord<N>): void {
    const token = begin(record);
    record.lookedAt = clock();
    spawn(async () => {
      try {
        const seen = await notes().look(record.note);
        if (stale(holder, record, token)) return;
        if (seen === "gone") holder.reader = null;
        else if (seen && "text" in seen) {
          healthy(record);
          const prevText = record.body && "text" in record.body ? record.body.text : undefined;
          const prevRaw = record.body && "text" in record.body ? record.body.raw : undefined;
          if (seen.text !== prevText || seen.raw !== prevRaw) set(record, seen);
        } else {
          failed(record, seen?.problem ?? "This note can't be read right now.");
        }
      } finally {
        done(record, token);
      }
    });
  }

  /**
   * Pins `note` to `holder`, replacing what it held, and reads it. The list it was pressed in says
   * its path and its repository; nothing after this asks the panel what it follows to draw it.
   */
  function open(spawn: Spawn, holder: ReaderHolder<N>, note: N): ReaderRecord<N> {
    const { shown } = following();
    const record: ReaderRecord<N> = {
      note,
      path: shown ? pathOf(shown.groups, note) : note.name,
      repo: shown?.repo ?? null,
      groups: shown?.groups ?? [],
      // Where the note's checkout and store are, for a paste's path relative to a terminal's folder.
      root: shown?.root ?? null,
      shelf: shown?.shelf ?? null,
      memory: shown?.memory ?? null,
      body: undefined,
      version: 0,
      busy: false,
      busyAt: 0,
      seq: 0,
      failures: 0,
      lookedAt: clock(),
      retryAt: 0,
    };
    holder.reader = record;
    prepare(record);
    if (note.kind !== "html") fetch(spawn, holder, record, note);
    return record;
  }

  /** One look at what `holder` shows: written again is read again, gone is dropped. */
  function watch(spawn: Spawn, holder: ReaderHolder<N>): void {
    const record = holder.reader;
    if (!record || record.note.kind === "html") return;
    const now = clock();
    if (record.busy) {
      // Never answered: given up, so that the next look is asked, and the late answer is ignored.
      if (now - record.busyAt < GIVE_UP) return;
      record.seq++;
      record.busy = false;
      failed(record, "This note did not answer.");
      return;
    }
    if (now < record.retryAt) return;
    const { shown } = following();
    if (shown?.repo && shown.repo === record.repo) {
      record.groups = shown.groups;
      prepare(record);
      const note = shown.groups
        .flatMap((group) => group.notes)
        .find((candidate) => candidate.id === record.note.id);
      if (note) {
        // A note that said it can't be read, or whose first read was given up, is read again
        // though its time didn't change.
        if (note.at !== record.note.at || record.body === undefined || "problem" in record.body) {
          record.retryAt = now + LOOK;
          fetch(spawn, holder, record, note);
        }
        return;
      }
    }
    // Not in the list followed: another repository, a store still being read, or a note gone,
    // which only the file itself can say.
    if (now - record.lookedAt < LOOK) return;
    look(spawn, holder, record);
  }

  /** Drops `record` if `holder` still shows it: the window it was drawn in went. */
  function drop(holder: ReaderHolder<N>, record: ReaderRecord<N> | null | undefined): void {
    if (record && holder.reader === record) holder.reader = null;
  }

  return { open, watch, drop };
}

/**
 * The words a search opened the reader on, for the section view to mark and scroll to: the note
 * (its file), the lower-case needle, and whether the scroll has been made. Any other way of opening
 * a note clears it (`view.float`).
 */
export const marks: ReaderMarks = { file: null, needle: "", scrolled: false };
