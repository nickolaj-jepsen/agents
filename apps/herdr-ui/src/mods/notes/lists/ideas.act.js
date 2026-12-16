// What Pick and Reject do to the files, over a host: nothing of Herdr is imported, so a spec runs it
// on a fake. Each write goes through the tab's guarded write (`../write.js`) and changes one
// `Status:` line per item, nothing else. What was decided and can be taken back is kept per store
// (`acts.js`); what a write made is also kept here, until the catalogue has read it, so that the next
// decision in the file starts from what was written and the list moves the item at once.
import { guardedWrite } from "../write.js";
import { createBatches, memoryOf, wordsOf } from "./acts.js";
import { applyEdits, itemsOf, statusEdit, wordsOfDecision } from "./ideas.pure.js";
import { without } from "./fixes.pure.js";

/** @typedef {{ text: string, warn: boolean }} Said */
/** @typedef {{ shelf?: string | null, memory?: string | null }} Where */

const batches = createBatches("item");
export const batchesIn = batches.batchesIn;

/**
 * What was written to a file and the catalogue has not read yet: `seen` the texts the catalogue may
 * still hold (the drawn text is `now` while it holds one of them), `now` the file as last written.
 * @type {Map<string, Map<string, { seen: Set<string>, now: string, read: { items: any[], text: string } | null }>>}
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

function remember(shelf, path, before, after) {
  const map = overlayOf(shelf);
  const kept = map.get(path) ?? { seen: new Set(), now: before, read: null };
  kept.seen.add(before).add(after);
  kept.now = after;
  kept.read = null;
  map.set(path, kept);
  version++;
}

/**
 * The file's items as the last write left them, while the catalogue's text is one this module has
 * seen; undefined (and forgotten) once the catalogue has caught up or the file was changed by
 * someone else.
 */
export function overOf(shelf, note, cached) {
  const map = overlays.get(shelf ?? "");
  const kept = map?.get(note.path);
  if (!map || !kept) return undefined;
  if (cached === undefined || cached === kept.now || !kept.seen.has(cached)) {
    map.delete(note.path);
    return undefined;
  }
  kept.read ??= { items: itemsOf(kept.now).items, text: kept.now };
  return kept.read;
}

/** The text the person's view of `note` stands on now: what was last written there, else `text`. */
const currentOf = (shelf, note, text) => {
  const kept = overlays.get(shelf ?? "")?.get(note.path);
  return kept?.seen.has(text) ? kept.now : text;
};

/** Forgets what was written and not yet read back (a spec starts from nothing). */
export const forgetWrites = () => {
  overlays.clear();
  version++;
};

/** The tab is left: every Undo goes. What was written stays drawn until the catalogue has it. */
export const leaveBatches = () => batches.clear();

/**
 * What a row's status says now, for the question before it is replaced; null when it says nothing.
 * @param {{ word?: string | null }[]} rows
 */
export function replacing(rows, verb) {
  const says = rows.filter((row) => row.word).map((row) => row.word);
  if (!says.length) return null;
  const first = says[0];
  const text =
    says.length === 1
      ? `Says: ${first}. Replace it?`
      : `${says.length} of these already say something, the first "${first}". Replace them?`;
  return { verb, text };
}

/**
 * Gives each of `rows` (the item rows of `ideasOf`, from one text per file) the decision `verb`,
 * one write per file, as of `clock()` in local time. The item written is the one the row shows: if
 * the file changed since it was read the guard refuses, and nothing looks the item up again in
 * newer text, except what this module wrote itself.
 * @param {Where} where
 * @param {{ id: string, note: any, number: number, title: string, item: any, text: string }[]} rows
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
    const found = now === base ? null : itemsOf(now).items;
    const edits = [];
    for (const row of list) {
      // After this module's own earlier write the item is found again by number and title: the
      // only change made to the file is that status line.
      const item = found
        ? found.find((i) => i.number === row.number && i.title === row.title)
        : row.item;
      const edit = item && statusEdit(now, item, words);
      if (edit) edits.push(edit);
      else failed.push(`Item ${row.number} of ${note.name} is not in the file as it was shown.`);
    }
    if (!edits.length) continue;
    const text = applyEdits(now, edits);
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
    remember(where.shelf, note.path, base, text);
    written.push({ note, original: now, written: text });
    done.push(...list.map((row) => row.id));
  }
  batches.record(where.shelf, written);
  const said = wordsOf("item", verb === "pick" ? "Picked" : "Rejected", done.length, failed);
  return { ...said, done };
}

/** Takes back the store's latest batch; the list shows what the files say again at once. */
export function undoDecided(host, where) {
  return batches.undo(host, where, (entry) => {
    remember(where.shelf, entry.note.path, entry.written, entry.original);
  });
}

/** The question before a status that says something is replaced: `{ verb, ids, text }`, or null. */
export const asked = {
  now: /** @type {null | { verb: "pick" | "reject", ids: string[], text: string }} */ (null),
};

/** One write at a time: a second press while one runs does nothing. */
export const running = { now: false };

export { without };
