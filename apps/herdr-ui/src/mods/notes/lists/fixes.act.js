// What Apply and Dismiss do to the files, over a host: nothing of Herdr is imported, so a spec runs
// it on a fake. Dismiss goes through the tab's guarded write (`../write.js`); Apply writes nothing,
// the agent that applies a fix resolves it, as docfix does.
//
// What was dismissed, hidden and can be undone is kept per store (its real folder, `shelf`) in this
// module, which every copy of the mod shares: the panel and the reader in a window or the dock see
// the same batches, and a note id (a file name, no repository in it) never leaks into another store.
// Words go to one place, the newest only: `say` (the panel's notice, or the reader's strip).
import { guardedWrite } from "../write.js";
import { applyOf, dismissedText, targetsOfFixes, visibleRows, without } from "./fixes.pure.js";

/**
 * @typedef {{ text: string, warn: boolean }} Said
 * @typedef {{ note: any, original: string, written: string }} Dismissal
 * @typedef {{ shelf?: string | null, memory?: string | null }} Where the store written to, and its memory folder
 */

/** @type {Map<string, { batches: Dismissal[][], hidden: Set<string> }>} */
const stores = new Map();
const NONE = new Set();

/** The ids dismissed from here in the store `shelf`. */
export const hiddenIn = (shelf) => stores.get(shelf ?? "")?.hidden ?? NONE;

/** How many dismissals the store `shelf` can take back, the latest last. */
export const batchesIn = (shelf) => stores.get(shelf ?? "")?.batches ?? [];

/** The tab is left: every Undo goes, and so do the marks and what was said. */
export function leave({ slice, say }) {
  stores.clear();
  slice.chosen = {};
  say(null);
}

const plural = (n) => `${n} fix${n === 1 ? "" : "es"}`;

/**
 * What a batch did, in words; `warn` when any part of it didn't happen.
 * @returns {Said}
 */
function wordsOf(verb, done, failed) {
  const head = done ? `${verb} ${plural(done)}.` : "";
  const text = [head, ...failed].filter(Boolean).join(" ");
  return { text, warn: failed.length > 0 };
}

const memoryOf = (note, where) => ({
  memory: note.type === "memory",
  memoryDir: where.memory ?? null,
});

/**
 * Dismisses each of `items` (`{ note, text }`, the text as it was read: the file's own, not the
 * reader's cleaned one), one file at a time, as docfix's own Dismiss records it at `clock()`. The
 * ones written are one batch of the store's Undo and hidden from its list.
 * @param {Where} where
 * @returns {Promise<Said & { done: string[] }>} `done`: the ids written.
 */
export async function dismissFixes(host, where, items, clock = () => Date.now()) {
  const now = new Date(clock()).toISOString();
  const done = [];
  const failed = [];
  for (const { note, text } of items) {
    const written = dismissedText(text, now);
    if (written === null) {
      failed.push(`${note.name} is not an open fix. Nothing was written.`);
      continue;
    }
    const r = await guardedWrite(host, {
      shelf: where.shelf ?? undefined,
      path: note.path,
      file: note.file,
      expected: text,
      text: written,
      ...memoryOf(note, where),
    });
    if (r.ok) done.push({ note, original: text, written });
    else failed.push(r.text);
  }
  if (done.length) {
    const key = where.shelf ?? "";
    const kept = stores.get(key) ?? { batches: [], hidden: new Set() };
    kept.batches.push(done);
    for (const d of done) kept.hidden.add(d.note.id);
    stores.set(key, kept);
  }
  return { ...wordsOf("Dismissed", done.length, failed), done: done.map((d) => d.note.id) };
}

/**
 * Takes back the store's latest batch: the original bytes go back into each file that still holds
 * what Dismiss wrote. What could not be put back stays the latest batch.
 * @param {Where} where
 * @returns {Promise<Said>}
 */
export async function undoDismiss(host, where) {
  const key = where.shelf ?? "";
  const kept = stores.get(key);
  const batch = kept?.batches.at(-1);
  if (!kept || !batch) return { text: "Nothing to undo.", warn: false };
  const done = [];
  const failed = [];
  for (const entry of batch) {
    const { note, original, written } = entry;
    const r = await guardedWrite(host, {
      shelf: where.shelf ?? undefined,
      path: note.path,
      file: note.file,
      expected: written,
      text: original,
      ...memoryOf(note, where),
    });
    if (r.ok) {
      done.push(entry);
      kept.hidden.delete(note.id);
    } else failed.push(r.text);
  }
  const left = batch.filter((e) => !done.includes(e));
  if (left.length) kept.batches[kept.batches.length - 1] = left;
  else kept.batches.pop();
  if (!kept.batches.length) stores.delete(key);
  return wordsOf("Restored", done.length, failed);
}

/**
 * Dismisses `rows` from `ctx`, then says what happened and takes the marks of what was written
 * away; the other marks, and any made meanwhile, stay.
 * @param {any} host
 * @param {{ slice: { chosen: Record<string, boolean> }, textOf: (note: any) => string | undefined,
 *   where: Where, say: (said: Said) => void, clock?: () => number }} ctx
 * @param {{ id: string, note: any }[]} rows
 */
export async function dismissRows(host, ctx, rows) {
  const items = rows.flatMap((row) => {
    const text = ctx.textOf(row.note);
    return text === undefined ? [] : [{ note: row.note, text }];
  });
  if (!items.length) return;
  const said = await dismissFixes(host, ctx.where, items, ctx.clock);
  ctx.slice.chosen = without(ctx.slice.chosen, said.done);
  ctx.say({ text: said.text, warn: said.warn });
}

/**
 * Apply's text for `pasteFrom`: docfix's prompt for `rows`, or `{ problem }` saying why there is
 * none (nothing is open any more, a name docfix would not give).
 * @returns {string | { problem: string }}
 */
export function applyPaste(rows, textOf) {
  const r = applyOf(rows, textOf);
  return "text" in r ? r.text : { problem: r.why };
}

/** The rows the list draws and Apply and Dismiss act on, in `shelf`'s store. */
export const drawnRows = (rows, shelf) => visibleRows(rows, hiddenIn(shelf));
export { targetsOfFixes };
