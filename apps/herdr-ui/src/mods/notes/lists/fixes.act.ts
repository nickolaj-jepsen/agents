// What Apply and Dismiss do to the files, over a host: nothing of Herdr is imported, so a spec runs
// it on a fake. Dismiss goes through the tab's guarded write (`../write.ts`); Apply writes nothing,
// the agent that applies a fix resolves it, as docfix does.
//
// What was dismissed, hidden and can be undone is kept per store (its real folder, `shelf`) in this
// module, which every copy of the mod shares: the panel and the reader in a window or the dock see
// the same batches, and a note id (a file name, no repository in it) never leaks into another store.
// Words go to one place, the newest only: `say` (the panel's notice, or the reader's strip).
import { guardedWrite, type WriteHost } from "../write.ts";
import {
  createBatches,
  exclusive,
  memoryOf,
  undoWords,
  wordsOf,
  type ActNote,
  type Said,
  type UndoWords,
  type Where,
  type Written,
} from "./acts.ts";
import { applyOf, dismissedText, targetsOfFixes, visibleRows, without } from "./fixes.pure.ts";

export type { Said, Where };

export type FixActNote = ActNote;

export type Dismissal<N extends FixActNote = FixActNote> = Written<N>;

export interface DismissItem<N extends FixActNote = FixActNote> {
  note: N;
  text: string;
}

export interface FixLeaveContext {
  slice: { chosen: Record<string, boolean> };
  say: (said: Said | null) => void;
}

export interface DismissRowsContext<N extends FixActNote = FixActNote> {
  slice: { chosen: Record<string, boolean> };
  textOf: (note: N) => string | undefined;
  where: Where;
  say: (said: Said) => void;
  clock?: () => number;
}

const batches = createBatches<FixActNote>("fix");

/** The ids dismissed from here in the store `shelf`. */
export const hiddenIn = batches.hiddenIn;

/** How many dismissals the store `shelf` can take back, the latest last. */
export const batchesIn = batches.batchesIn;

/** The tab is left: every Undo goes, and so do the marks and what was said. */
export function leave({ slice, say }: FixLeaveContext): void {
  batches.clear();
  slice.chosen = {};
  say(null);
}

/**
 * Dismisses each of `items` (`{ note, text }`, the text as it was read: the file's own, not the
 * reader's cleaned one), one file at a time, as docfix's own Dismiss records it at `clock()`. The
 * ones written are one batch of the store's Undo and hidden from its list.
 * @returns `done`: the ids written.
 */
export async function dismissFixes<N extends FixActNote>(
  host: WriteHost,
  where: Where,
  items: readonly DismissItem<N>[],
  clock: () => number = () => Date.now(),
): Promise<Said & { done: string[] }> {
  const now = new Date(clock()).toISOString();
  const done: Written<N>[] = [];
  const failed: string[] = [];
  for (const { note, text } of items) {
    const written = dismissedText(text, now);
    if (written === null) {
      failed.push(`${note.name ?? ""} is not an open fix. Nothing was written.`);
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
 */
export const undoDismiss = (host: WriteHost, where: Where): Promise<Said> =>
  batches.undo(host, where);

/**
 * `dismissFixes` and `undoDismiss` as the buttons and keys run them: one write at a time, shared
 * with Pick and Reject (`exclusive`). A press while another write runs does nothing: undefined.
 */
export const dismissOnce = <N extends FixActNote>(
  host: WriteHost,
  where: Where,
  items: readonly DismissItem<N>[],
  clock?: () => number,
): Promise<(Said & { done: string[] }) | undefined> =>
  exclusive(() => dismissFixes(host, where, items, clock));

export const undoOnce = (host: WriteHost, where: Where): Promise<Said | undefined> =>
  exclusive(() => undoDismiss(host, where));

/** What the Undo control of `shelf`'s store says: of the latest batch, which is what a press restores. */
export const undoWordsIn = (shelf: string | null | undefined): UndoWords =>
  undoWords(batches.batchesIn(shelf).at(-1) ?? [], "fix");

/**
 * Dismisses `rows` from `ctx`, then says what happened and takes the marks of what was written
 * away; the other marks, and any made meanwhile, stay.
 */
export async function dismissRows<N extends FixActNote>(
  host: WriteHost,
  ctx: DismissRowsContext<N>,
  rows: readonly { id: string; note: N }[],
): Promise<void> {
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
 */
export function applyPaste<N extends { name?: string }>(
  rows: readonly { note: N }[],
  textOf: (note: N) => string | undefined,
): string | { problem: string } {
  const r = applyOf(rows, textOf);
  return "text" in r ? r.text : { problem: r.why };
}

/** The rows the list draws and Apply and Dismiss act on, in `shelf`'s store. */
export const drawnRows = <R extends { id: string }>(
  rows: R[],
  shelf: string | null | undefined,
): R[] => visibleRows(rows, hiddenIn(shelf));

export { targetsOfFixes };
