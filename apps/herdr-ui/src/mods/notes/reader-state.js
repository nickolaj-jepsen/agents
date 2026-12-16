// The reader's own state, apart from the panel's: the note the floating window shows, pinned to it.
// The window keeps its note and its words whatever the panel follows and wherever focus goes; it is
// dropped on Close, when that note's file is gone, or when another note replaces it. While the
// note's repository is the one followed, the store's list says when it was written again; otherwise
// a bounded look at that one file does, every `LOOK`. Pure: no Herdr, so a spec drives it.
import { pathOf } from "./work.js";

/** How often a note outside the followed store is looked at: one stat and one bounded read. */
export const LOOK = 2000;

/**
 * The note read in the floating window: one for every copy, since the window is one.
 * `reader`: `{ note, path, repo, groups, root, shelf, body, version, busy, lookedAt, retryAt }`, or null; `groups`
 * is the list the note was opened from, for the contents panel's sibling notes: the window can't ask
 * the panel, whose folder may be another by then.
 */
export const floating = {
  reader: null,
  /** The overlay's id, the app window's size it was placed for, and the panel's width then. */
  id: null,
  placed: null,
  panel: null,
};

/**
 * Whether the contents panel is open, kept for each mode of the reader apart: open when floating,
 * closed when docked (item 8), until the person changes it. Shared by every copy.
 */
export const contents = { floating: true, docked: false };

/**
 * Where the one reader is: `mode` is "floating" (a window) or "docked" (the layout's block), the
 * one used last, floating the first time; `width` is the dock's width as the person dragged it, or
 * null. `save` is what keeps the state across a restart (main.js wires it to Herdr's `setShared`).
 */
export const place = { mode: "floating", width: null, save: null };

/** What lasts: the mode, each mode's contents state and the dock's width. */
export const snapshotState = () => ({
  mode: place.mode,
  contents: { ...contents },
  width: place.width,
});

/** Takes back what `snapshotState` made, ignoring any part that isn't what it should be. */
export function restoreState(value) {
  if (!value || typeof value !== "object") return;
  if (value.mode === "floating" || value.mode === "docked") place.mode = value.mode;
  for (const key of ["floating", "docked"])
    if (typeof value.contents?.[key] === "boolean") contents[key] = value.contents[key];
  if (Number.isFinite(value.width) && value.width > 0) place.width = value.width;
}

/** Moves the reader to `mode` and keeps it. */
export const setMode = (mode) => {
  place.mode = mode;
  place.save?.();
};

/** Opens or closes the contents panel of `mode`. */
export const toggleContents = (mode) => {
  contents[mode] = !contents[mode];
  place.save?.();
  return contents[mode];
};

/**
 * The reader's steps.
 * @param notes The steps over the notes plugin's lib (`createNotes` in work.js): `read`, `look`.
 * @param following The followed folder and the list shown for it (the controller's `following`).
 * @param clock The time in ms.
 * @param prepare Works out what a draw of `record` will need, outside the draw: with no text when
 *   it opens or its list changes, then with its text in the task that read it.
 */
export function createReader({
  notes,
  following,
  clock = () => Date.now(),
  prepare = (_record, _text = undefined, _raw = undefined) => {},
}) {
  /** Records a new body; `version` is what a window compares to know it has to redraw. */
  const set = (record, body) => {
    if (body && "text" in body) prepare(record, body.text, "raw" in body ? body.raw : undefined);
    record.body = body;
    record.version++;
  };

  /** Reads `note` into `record`. A failure after words were shown keeps them, and is tried again. */
  function fetch(spawn, holder, record, note) {
    record.busy = true;
    spawn(async () => {
      try {
        const body = await notes().read(note);
        if (holder.reader !== record) return;
        if ("problem" in body && record.body && "text" in record.body) {
          record.retryAt = clock() + LOOK;
          return;
        }
        record.note = note;
        set(record, body);
      } finally {
        record.busy = false;
      }
    });
  }

  /** The bounded look at the note's own file: gone closes it, new words are drawn. */
  function look(spawn, holder, record) {
    record.busy = true;
    record.lookedAt = clock();
    spawn(async () => {
      try {
        const seen = await notes().look(record.note);
        if (holder.reader !== record) return;
        if (seen === "gone") holder.reader = null;
        else if (seen && (seen.text !== record.body?.text || seen.raw !== record.body?.raw))
          set(record, seen);
      } finally {
        record.busy = false;
      }
    });
  }

  /**
   * Pins `note` to `holder`, replacing what it held, and reads it. The list it was pressed in says
   * its path and its repository; nothing after this asks the panel what it follows to draw it.
   */
  function open(spawn, holder, note) {
    const { shown } = following();
    const record = {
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
      lookedAt: clock(),
      retryAt: 0,
    };
    holder.reader = record;
    prepare(record);
    if (note.kind !== "html") fetch(spawn, holder, record, note);
    return record;
  }

  /** One look at what `holder` shows: written again is read again, gone is dropped. */
  function watch(spawn, holder) {
    const record = holder.reader;
    if (!record || record.busy || record.note.kind === "html") return;
    const now = clock();
    if (now < record.retryAt) return;
    const { shown } = following();
    if (shown?.repo && shown.repo === record.repo) {
      record.groups = shown.groups;
      prepare(record);
      const note = shown.groups
        .flatMap((group) => group.notes)
        .find((candidate) => candidate.id === record.note.id);
      if (note) {
        if (note.at !== record.note.at) fetch(spawn, holder, record, note);
        return;
      }
    }
    // Not in the list followed: another repository, a store still being read, or a note gone,
    // which only the file itself can say.
    if (now - record.lookedAt < LOOK) return;
    look(spawn, holder, record);
  }

  /** Drops `record` if `holder` still shows it: the window it was drawn in went. */
  function drop(holder, record) {
    if (record && holder.reader === record) holder.reader = null;
  }

  return { open, watch, drop };
}

/**
 * The words a search opened the reader on, for the section view to mark and scroll to: the note
 * (its file), the lower-case needle, and whether the scroll has been made. Any other way of opening
 * a note clears it (`view.float`).
 */
export const marks = { file: null, needle: "", scrolled: false };
