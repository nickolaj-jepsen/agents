// What Pick and Reject do to the files, over a host: nothing of Herdr is imported, so a spec runs it
// on a fake. Each write goes through the tab's guarded write (`../write.js`) and changes one
// `Status:` line per item, nothing else. What was decided and can be taken back is kept per store
// (`acts.js`); what a write made is also kept here, until the catalogue has read it, so that the next
// decision in the file starts from what was written and the list moves the item at once.
import { guardedWrite } from "../write.js";
import { createBatches, memoryOf, wordsOf } from "./acts.js";
import { applyEdits, itemsOf, statusEdit, unreadable, wordsOfDecision } from "./ideas.pure.js";
import { without } from "./fixes.pure.js";

/** @typedef {{ text: string, warn: boolean }} Said */
/** @typedef {{ shelf?: string | null, memory?: string | null }} Where */

const batches = createBatches("item");
export const batchesIn = batches.batchesIn;

/**
 * What was written to a file and the catalogue has not read yet: `now` the file as last written, and
 * `seen` the texts the catalogue may still hold, each with the note's time it was read at (undefined
 * until the catalogue has read it). The drawn text is `now` while the catalogue holds one of them at
 * its time: the same text at another time is the file put back by someone else.
 * @type {Map<string, Map<string, { seen: Map<string, number | undefined>, now: string, read: { items: any[], text: string } | null }>>}
 */
const overlays = new Map();
let version = 0;

/** Changes whenever a write or an Undo changed what a list draws: a dep of the list's memo. */
export const versionOf = () => version;

const overlayOf = (shelf) => {
  const key = shelf ?? "";
  if (!overlays.has(key)) overlays.set(key, new Map());
  return /** @type {Map<string, any>} */ (overlays.get(key));
};

function remember(shelf, path, before, after, at) {
  const map = overlayOf(shelf);
  const kept = map.get(path) ?? { seen: new Map([[before, at]]), now: before, read: null };
  if (!kept.seen.has(before)) kept.seen.set(before, undefined);
  kept.seen.set(after, undefined);
  kept.now = after;
  kept.read = null;
  map.set(path, kept);
  version++;
}

/** Whether `text`, at `note`'s time, is one from before the last write. */
const standsIn = (kept, note, text) =>
  kept.seen.has(text) && (kept.seen.get(text) ?? note.at) === note.at;

/**
 * The file's items as the last write left them, while the catalogue's text is one this module has
 * seen; undefined (and forgotten) once the catalogue has caught up or the file was changed by
 * someone else.
 */
export function overOf(shelf, note, cached) {
  const map = overlays.get(shelf ?? "");
  const kept = map?.get(note.path);
  if (!map || !kept) return undefined;
  if (cached === undefined || cached === kept.now || !standsIn(kept, note, cached)) {
    map.delete(note.path);
    return undefined;
  }
  // Learned here only: a row's own text may be what was written, at the time of the one before.
  kept.seen.set(cached, note.at);
  kept.read ??= { items: itemsOf(kept.now).items, text: kept.now };
  return kept.read;
}

/** The text the person's view of `note` stands on now: what was last written there, else `text`. */
const currentOf = (shelf, note, text) => {
  const kept = overlays.get(shelf ?? "")?.get(note.path);
  return kept && standsIn(kept, note, text) ? kept.now : text;
};

/** Forgets what was written and not yet read back (a spec starts from nothing). */
export const forgetWrites = () => {
  overlays.clear();
  version++;
};

/** The tab is left: every Undo goes. What was written stays drawn until the catalogue has it. */
export const leaveBatches = () => batches.clear();

const shorten = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);

/**
 * What the rows' statuses say, for the question before they are replaced; null when none says
 * anything. One row is named and its status quoted (about 60 characters); several say how many.
 * @param {{ word?: string | null, number?: number, title?: string }[]} rows
 */
export function replacing(rows, verb) {
  const says = rows.filter((row) => row.word);
  if (!says.length) return null;
  const [first] = says;
  const named = `item ${first.number}, "${shorten(first.title ?? "", 40)}"`;
  const quoted = `"${shorten(first.word ?? "", 60)}"`;
  const text =
    rows.length === 1
      ? `Item ${first.number}, "${shorten(first.title ?? "", 40)}", already says ${quoted}. Replace it?`
      : says.length === 1
        ? `1 of these ${rows.length} ideas already has a status: ${named} says ${quoted}. Replace it?`
        : `${says.length} of these ${rows.length} ideas already have a status, among them ${named}, which says ${quoted}. Replace them?`;
  return { verb, text };
}

/**
 * The question before a status that says something is replaced, or null. It belongs to `from` (the
 * list or the reader that raised it), to the store `shelf` and to the texts its rows had.
 */
export const asked = {
  now: /** @type {null | { verb: "pick" | "reject", from: "list" | "reader", shelf: string | null, rows: { id: string, text: string }[] }} */ (
    null
  ),
};

/** One write at a time: a second press while one runs does nothing. */
export const running = { now: false };

/** Runs `fn` unless a write is running; undefined then. A throw frees the guard. */
export async function exclusive(fn) {
  if (running.now) return undefined;
  running.now = true;
  try {
    return await fn();
  } finally {
    running.now = false;
  }
}

/**
 * The question as it stands against the rows drawn now: the rows it still names, the words for
 * them, and `stale` when a row's text changed or a row went since it was asked. Null when it is
 * gone: asked elsewhere, in another store, no row left, or nothing left that says anything.
 * @param {"list" | "reader"} from
 */
export function liveAsk(from, shelf, rows) {
  const ask = asked.now;
  if (!ask || ask.from !== from || ask.shelf !== (shelf ?? null)) return null;
  const now = ask.rows.flatMap((r) => rows.filter((row) => row.id === r.id));
  const question = now.length ? replacing(now, ask.verb) : null;
  if (!question) return null;
  const stale = now.length !== ask.rows.length || ask.rows.some((r, i) => r.text !== now[i].text);
  return { verb: ask.verb, rows: now, text: question.text, stale };
}

/**
 * Pick or Reject on `rows`: "ask" when one has a status that says something (the question is set,
 * replacing any other; asking again never confirms), else "write".
 * @param {"list" | "reader"} from
 */
export function choose(from, shelf, rows, verb) {
  const question = replacing(rows, verb);
  if (!question) {
    asked.now = null;
    return "write";
  }
  asked.now = {
    verb,
    from,
    shelf: shelf ?? null,
    rows: rows.map((r) => ({ id: r.id, text: r.text })),
  };
  return "ask";
}

/**
 * Yes to the question, against the rows drawn now: `{ verb, rows }` to write, `{ again: true }`
 * when what the rows say changed (the question now holds what is there), or null when it is gone.
 * @param {"list" | "reader"} from
 */
export function confirmAsk(from, shelf, rows) {
  const live = liveAsk(from, shelf, rows);
  if (!live) {
    asked.now = null;
    return null;
  }
  if (live.stale) {
    asked.now = {
      verb: live.verb,
      from,
      shelf: shelf ?? null,
      rows: live.rows.map((r) => ({ id: r.id, text: r.text })),
    };
    return { again: true };
  }
  asked.now = null;
  return { verb: live.verb, rows: live.rows };
}

/**
 * Gives each of `rows` (the item rows of `ideasOf`, from one text per file) the decision `verb`,
 * one write per file, as of `clock()` in local time. The item written is the one the row shows: if
 * the file changed since it was read the guard refuses, and nothing looks the item up again in
 * newer text, except what this module wrote itself.
 * @param {Where} where
 * @param {{ id: string, index: number, note: any, number: number, title: string, item: any, text: string }[]} rows
 * @returns {Promise<Said & { done: string[] }>} `done`: the row ids written.
 */
export async function decideRows(host, where, rows, verb, clock = () => Date.now()) {
  const words = wordsOfDecision(verb, clock());
  const files = new Map();
  for (const row of rows) {
    const list = files.get(row.note.id) ?? [];
    list.push(row);
    files.set(row.note.id, list);
  }
  const done = [];
  const failed = [];
  const written = [];
  for (const list of files.values()) {
    const { note } = list[0];
    const base = list[0].text;
    const now = currentOf(where.shelf, note, base);
    const before = itemsOf(now).items;
    const edits = [];
    const edited = new Map();
    const rowsDone = [];
    for (const row of list) {
      // The item is the one at the row's place; after this module's own earlier write only status
      // lines changed, so the place is still right, and anyone else's change is refused below.
      const item = before[row.index];
      const edit =
        item &&
        item.number === row.number &&
        item.title === row.title &&
        statusEdit(now, item, words);
      if (!edit || edited.has(row.index)) {
        failed.push(`Item ${row.number} of ${note.name} is not in the file as it was shown.`);
        continue;
      }
      edits.push(edit);
      edited.set(row.index, words);
      rowsDone.push(row);
    }
    if (!edits.length) continue;
    const text = applyEdits(now, edits);
    const bad = unreadable(before, text, edited);
    if (bad) {
      const n = before[bad.index].number;
      failed.push(
        bad.why === "unclosed"
          ? `Item ${n} of ${note.name} ends in a code block that is never closed, so a status there would not count. Nothing was written.`
          : `Item ${n} of ${note.name} would not read back with its new status, or another item would change. Nothing was written.`,
      );
      continue;
    }
    const r = await guardedWrite(host, {
      shelf: where.shelf ?? undefined,
      path: note.path,
      file: note.file,
      expected: now,
      text,
      ...memoryOf(note, where),
    });
    if (!r.ok) {
      failed.push(r.text);
      continue;
    }
    remember(where.shelf, note.path, base, text, note.at);
    written.push({ note, original: now, written: text, count: rowsDone.length });
    done.push(...rowsDone.map((row) => row.id));
  }
  batches.record(where.shelf, written);
  const said = wordsOf("item", verb === "pick" ? "Picked" : "Rejected", done.length, failed);
  return { ...said, done };
}

/** Takes back the store's latest batch; the list shows what the files say again at once. */
export function undoDecided(host, where) {
  return batches.undo(host, where, (entry) => {
    remember(where.shelf, entry.note.path, entry.written, entry.original, undefined);
  });
}

export { without };
