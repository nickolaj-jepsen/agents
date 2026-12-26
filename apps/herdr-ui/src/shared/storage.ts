// Typed `localStorage` JSON helpers: corrupt or wrong-shaped stored values fall back cleanly.
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const isArray = (v: unknown): v is unknown[] => Array.isArray(v);
export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
export const isObjectOfObjects = (v: unknown): v is Record<string, Record<string, unknown>> =>
  isObject(v) && Object.values(v).every(isObject);

/** Reads JSON from `storage`, returning `fallback` when absent, malformed, or failing `ok`. */
export function readStorage<T>(
  storage: Pick<StorageLike, "getItem">,
  key: string,
  fallback: T,
  ok: (v: unknown) => boolean,
): T {
  try {
    const raw = storage.getItem(key);
    if (raw == null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return ok(parsed) ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Serializes `value` as JSON into `storage`. */
export function writeStorage(storage: StorageLike, key: string, value: unknown): void {
  storage.setItem(key, JSON.stringify(value));
}
