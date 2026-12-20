// What Dismiss (Fixes) and Pick and Reject (Ideas) share: a tab's written batches kept per store
// (its real folder, `shelf`), and the words of what a batch did. Nothing of Herdr is imported.
// A note id (a file name, no repository in it) never leaks into another store.
import { guardedWrite } from "../write.js";

/**
 * @typedef {{ text: string, warn: boolean }} Said
 * @typedef {{ note: any, original: string, written: string, count?: number }} Written one file the batch changed, `count` the items (default one) it holds
 * @typedef {{ shelf?: string | null, memory?: string | null }} Where the store written to, and its memory folder
 */

const NONE = new Set();

/** One write at a time, Dismiss and Undo and Pick alike: a second press while one runs does nothing. */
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

/** The note's own memory flag and the store's memory folder, as `guardedWrite` takes them. */
export const memoryOf = (note, where) => ({
  memory: note.type === "memory" || note.type === "artifact",
  memoryDir: where.memory ?? null,
});

/** `noun` for one, its plural for any other number. */
export const plural = (noun, n) => (n === 1 ? noun : noun.endsWith("x") ? `${noun}es` : `${noun}s`);

/** How many items or fixes a batch holds: an entry is a file with `count` of them. */
export const countOf = (batch) => batch.reduce((n, e) => n + (e.count ?? 1), 0);

/**
 * What a batch did, in words; `warn` when any part of it didn't happen.
 * @returns {Said}
 */
export function wordsOf(noun, verb, done, failed) {
  const head = done ? `${verb} ${done} ${plural(noun, done)}.` : "";
  return { text: [head, ...failed].filter(Boolean).join(" "), warn: failed.length > 0 };
}

/**
 * The Undo control's words for the latest batch: how many come back, and which.
 * @param {Written[]} batch
 */
export function undoWords(batch, noun) {
  const n = countOf(batch);
  const names = batch.map((e) => (e.note.path ?? e.note.name).split("/").pop()).join(", ");
  return {
    label: n > 1 ? `Undo (${n})` : "Undo",
    tooltip:
      n > 1
        ? `Puts all ${n} ${plural(noun, n)} of the latest batch back as they were: ${names}`
        : `Puts ${names} back as it was`,
  };
}

/** One tab's batches. Every copy of the mod shares the module that makes one. */
export function createBatches(noun) {
  /** @type {Map<string, { batches: Written[][], hidden: Set<string> }>} */
  const stores = new Map();
  return {
    /** The ids hidden from the store `shelf`'s list. */
    hiddenIn: (shelf) => stores.get(shelf ?? "")?.hidden ?? NONE,
    /** The batches the store `shelf` can take back, the latest last. */
    batchesIn: (shelf) => stores.get(shelf ?? "")?.batches ?? [],
    /** Keeps `done` as the store's latest batch; `hide` ids go from its list until taken back. */
    record(shelf, done, hide = []) {
      if (!done.length) return;
      const key = shelf ?? "";
      const kept = stores.get(key) ?? { batches: [], hidden: new Set() };
      kept.batches.push(done);
      for (const id of hide) kept.hidden.add(id);
      stores.set(key, kept);
    },
    clear: () => stores.clear(),
    /**
     * Takes back the store's latest batch: the original bytes go back into each file that still
     * holds what was written. What could not be put back stays the latest batch.
     * @param {Where} where
     * @param {(entry: Written) => void} [onBack] a file given back
     * @returns {Promise<Said>}
     */
    async undo(host, where, onBack = undefined) {
      const key = where.shelf ?? "";
      const kept = stores.get(key);
      const batch = kept?.batches.at(-1);
      if (!kept || !batch) return { text: "Nothing to undo.", warn: false };
      const done = [];
      const dropped = [];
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
          onBack?.(entry);
        } else if (r.why === "failed") failed.push(r.text);
        else {
          // Changed, gone or refused: that will not succeed later, so the entry leaves the batch
          // (older batches stay reachable) and the list shows what the file says now.
          dropped.push(entry);
          kept.hidden.delete(note.id);
          failed.push(`${r.text.replace(/ Nothing was written\.$/, "")} It was not put back.`);
        }
      }
      const left = batch.filter((e) => !done.includes(e) && !dropped.includes(e));
      if (left.length) kept.batches[kept.batches.length - 1] = left;
      else kept.batches.pop();
      if (!kept.batches.length) stores.delete(key);
      return wordsOf(noun, "Restored", countOf(done), failed);
    },
  };
}
