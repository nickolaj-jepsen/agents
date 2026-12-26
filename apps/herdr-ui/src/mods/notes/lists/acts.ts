// What Dismiss (Fixes) and Pick and Reject (Ideas) share: a tab's written batches kept per store
// (its real folder, `shelf`), and the words of what a batch did. Nothing of Herdr is imported.
// A note id (a file name, no repository in it) never leaks into another store.
import { guardedWrite, type WriteHost } from "../write.ts";

export interface Said {
  text: string;
  warn: boolean;
}

export interface NamedNote {
  path?: string;
  name?: string;
}

export interface ActNote extends NamedNote {
  id: string;
  file?: string;
  type?: string;
}

/** One file the batch changed; `count` is the items (default one) it holds. */
export interface Written<N extends NamedNote = ActNote> {
  note: N;
  original: string;
  written: string;
  count?: number;
}

/** The store written to, and its memory folder. */
export interface Where {
  shelf?: string | null;
  memory?: string | null;
}

export interface UndoWords {
  label: string;
  tooltip: string;
}

export interface Batches<N extends ActNote = ActNote> {
  /** The ids hidden from the store `shelf`'s list. */
  hiddenIn: (shelf: string | null | undefined) => ReadonlySet<string>;
  /** The batches the store `shelf` can take back, the latest last. */
  batchesIn: (shelf: string | null | undefined) => Written<N>[][];
  /** Keeps `done` as the store's latest batch; `hide` ids go from its list until taken back. */
  record: (shelf: string | null | undefined, done: Written<N>[], hide?: readonly string[]) => void;
  clear: () => void;
  /**
   * Takes back the store's latest batch: the original bytes go back into each file that still
   * holds what was written. What could not be put back stays the latest batch.
   */
  undo: (host: WriteHost, where: Where, onBack?: (entry: Written<N>) => void) => Promise<Said>;
}

const NONE: ReadonlySet<string> = new Set();

/** One write at a time, Dismiss and Undo and Pick alike: a second press while one runs does nothing. */
export const running: { now: boolean } = { now: false };

/** Runs `fn` unless a write is running; undefined then. A throw frees the guard. */
export async function exclusive<T>(fn: () => Promise<T> | T): Promise<T | undefined> {
  if (running.now) return undefined;
  running.now = true;
  try {
    return await fn();
  } finally {
    running.now = false;
  }
}

/** The note's own memory flag and the store's memory folder, as `guardedWrite` takes them. */
export const memoryOf = (
  note: { type?: string },
  where: Where,
): { memory: boolean; memoryDir: string | null } => ({
  memory: note.type === "memory" || note.type === "artifact",
  memoryDir: where.memory ?? null,
});

/** `noun` for one, its plural for any other number. */
export const plural = (noun: string, n: number): string =>
  n === 1 ? noun : noun.endsWith("x") ? `${noun}es` : `${noun}s`;

/** How many items or fixes a batch holds: an entry is a file with `count` of them. */
export const countOf = (batch: readonly { count?: number }[]): number =>
  batch.reduce((n, e) => n + (e.count ?? 1), 0);

/** What a batch did, in words; `warn` when any part of it didn't happen. */
export function wordsOf(noun: string, verb: string, done: number, failed: readonly string[]): Said {
  const head = done ? `${verb} ${done} ${plural(noun, done)}.` : "";
  return { text: [head, ...failed].filter(Boolean).join(" "), warn: failed.length > 0 };
}

/** The Undo control's words for the latest batch: how many come back, and which. */
export function undoWords(batch: readonly Written<NamedNote>[], noun: string): UndoWords {
  const n = countOf(batch);
  const names = batch
    .map((e) => (e.note.path ?? e.note.name ?? "").split("/").pop() ?? "")
    .join(", ");
  return {
    label: n > 1 ? `Undo (${n})` : "Undo",
    tooltip:
      n > 1
        ? `Puts all ${n} ${plural(noun, n)} of the latest batch back as they were: ${names}`
        : `Puts ${names} back as it was`,
  };
}

/** One tab's batches. Every copy of the mod shares the module that makes one. */
export function createBatches<N extends ActNote = ActNote>(noun: string): Batches<N> {
  const stores = new Map<string, { batches: Written<N>[][]; hidden: Set<string> }>();
  return {
    hiddenIn: (shelf) => stores.get(shelf ?? "")?.hidden ?? NONE,
    batchesIn: (shelf) => stores.get(shelf ?? "")?.batches ?? [],
    record(shelf, done, hide = []) {
      if (!done.length) return;
      const key = shelf ?? "";
      const kept = stores.get(key) ?? { batches: [], hidden: new Set() };
      kept.batches.push(done);
      for (const id of hide) kept.hidden.add(id);
      stores.set(key, kept);
    },
    clear: () => stores.clear(),
    async undo(host, where, onBack = undefined) {
      const key = where.shelf ?? "";
      const kept = stores.get(key);
      const batch = kept?.batches.at(-1);
      if (!kept || !batch) return { text: "Nothing to undo.", warn: false };
      const done: Written<N>[] = [];
      const dropped: Written<N>[] = [];
      const failed: string[] = [];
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
