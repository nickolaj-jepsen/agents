// The reader's own state, apart from the panel's: the note the floating window shows, pinned to it.
// The window keeps its note and its words whatever the panel follows and wherever focus goes; it is
// dropped on Close, when that note's file is gone, or when another note replaces it. While the
// note's repository is the one followed, the store's list says when it was written again; otherwise
// a bounded look at that one file does, every `LOOK`. Pure: no Herdr, so a spec drives it.
import { pathOf } from "./work.js";

/** How often a note outside the followed store is looked at: one stat and one bounded read. */
export const LOOK = 2000;
/** How long a read or look may go unanswered before it is given up, and the reader goes on. */
export const GIVE_UP = 10_000;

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
  /** The mode the note is drawn in: `place.mode` is the one asked for, which a dock that can't open leaves unmet. */
  drawn: /** @type {"floating" | "docked" | null} */ (null),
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
  floating.drawn = mode;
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

  /**
   * Starts a read or look of `record`: false while one is out. The answer of one that was given up
   * is `stale`, and changes nothing.
   */
  function begin(record) {
    record.busy = true;
    record.busyAt = clock();
    return ++record.seq;
  }
  const stale = (holder, record, token) => holder.reader !== record || record.seq !== token;
  const done = (record, token) => {
    if (record.seq === token) record.busy = false;
  };

  /**
   * A read or look that could not tell the note's words. The old words stay through the first; the
   * second says why instead, and it is tried again every `LOOK` either way.
   */
  function failed(record, why) {
    record.retryAt = clock() + LOOK;
    if (++record.failures < 2) return;
    if (record.body && "problem" in record.body && record.body.problem === why) return;
    set(record, { problem: why });
  }
  const healthy = (record) => {
    record.failures = 0;
  };

  /** Reads `note` into `record`. A failure after words were shown keeps them, and is tried again. */
  function fetch(spawn, holder, record, note) {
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
  function look(spawn, holder, record) {
    const token = begin(record);
    record.lookedAt = clock();
    spawn(async () => {
      try {
        const seen = await notes().look(record.note);
        if (stale(holder, record, token)) return;
        if (seen === "gone") holder.reader = null;
        else if (seen && "text" in seen) {
          healthy(record);
          if (seen.text !== record.body?.text || seen.raw !== record.body?.raw) set(record, seen);
        } else failed(record, seen?.problem ?? "This note can't be read right now.");
      } finally {
        done(record, token);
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
  function watch(spawn, holder) {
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
