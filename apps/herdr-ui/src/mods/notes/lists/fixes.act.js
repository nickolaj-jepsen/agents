// What Apply and Dismiss do to the files, over a host: nothing of Herdr is imported, so a spec runs
// it on a fake. Dismiss goes through the tab's guarded write (`../write.js`); Apply writes nothing,
// the agent that applies a fix resolves it, as docfix does.
//
// What was dismissed, hidden and can be undone is kept per store (its real folder, `shelf`) in this
// module, which every copy of the mod shares: the panel and the reader in a window or the dock see
// the same batches, and a note id (a file name, no repository in it) never leaks into another store.
// Words go to one place, the newest only: `say` (the panel's notice, or the reader's strip).
import { guardedWrite } from "../write.js";
import { createBatches, exclusive, memoryOf, undoWords, wordsOf } from "./acts.js";
import { applyOf, dismissedText, targetsOfFixes, visibleRows, without } from "./fixes.pure.js";

/**
 * @typedef {{ text: string, warn: boolean }} Said
 * @typedef {{ note: any, original: string, written: string }} Dismissal
 * @typedef {{ shelf?: string | null, memory?: string | null }} Where
 */

const batches = createBatches("fix");

/** The ids dismissed from here in the store `shelf`. */
export const hiddenIn = batches.hiddenIn;

/** How many dismissals the store `shelf` can take back, the latest last. */
export const batchesIn = batches.batchesIn;

/** The tab is left: every Undo goes, and so do the marks and what was said. */
export function leave({ slice, say }) {
  batches.clear();
  slice.chosen = {};
  say(null);
}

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
  batches.record(
    where.shelf,
    done,
    done.map((d) => d.note.id),
  );
  return { ...wordsOf("fix", "Dismissed", done.length, failed), done: done.map((d) => d.note.id) };
}

/**
 * Takes back the store's latest batch: the original bytes go back into each file that still holds
 * what Dismiss wrote. What could not be put back stays the latest batch.
 * @param {Where} where
 * @returns {Promise<Said>}
 */
export const undoDismiss = (host, where) => batches.undo(host, where);

/**
 * `dismissFixes` and `undoDismiss` as the buttons and keys run them: one write at a time, shared
 * with Pick and Reject (`exclusive`). A press while another write runs does nothing: undefined.
 */
export const dismissOnce = (host, where, items, clock) =>
  exclusive(() => dismissFixes(host, where, items, clock));
export const undoOnce = (host, where) => exclusive(() => undoDismiss(host, where));

/** What the Undo control of `shelf`'s store says: of the latest batch, which is what a press restores. */
export const undoWordsIn = (shelf) => undoWords(batches.batchesIn(shelf).at(-1) ?? [], "fix");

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
  const said = await dismissOnce(host, ctx.where, items, ctx.clock);
  if (!said) return;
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
