import { base64ByteLength, type Preview } from "./images.ts";

/** The pictures the sheet keeps: the newest of a session's, never more. */
export const SHEET_PICTURES = 12;
/** The inline bytes (base64, as the pictures carry them) the sheet keeps across all of them. */
export const SHEET_BYTES = 8 * 1024 * 1024;

/** How many pictures' keys are remembered as seen: far more than a session draws. */
const SEEN_KEYS = 4096;

/** What the sheet keeps of a picture: what drawing it again needs, and nothing else. */
export type Shot = Pick<Preview, "key" | "size" | "alt"> &
  Partial<Pick<Preview, "source" | "path" | "original">> & {
    /** The inline bytes of the picture, counted once when the shot is made. */
    bytes?: number;
  };

const bytesOf = (shot: Shot) =>
  shot.bytes ?? (shot.source && "png" in shot.source ? base64ByteLength(shot.source.png) : 0);

/** A picture's keepsake: only the fields of `Shot`, so no other field of a preview is held. */
export const shotOf = (p: Shot): Shot => ({
  key: p.key,
  ...(p.source && "png" in p.source ? { bytes: base64ByteLength(p.source.png) } : {}),
  ...(p.source ? { source: p.source } : {}),
  size: p.size,
  alt: p.alt,
  ...(p.path ? { path: p.path } : {}),
  ...(p.original ? { original: p.original } : {}),
});

/**
 * The list with `add` kept in it. A picture already there (same key) is replaced where it stands;
 * a new one goes last. The oldest then fall out until at most `maxPictures` remain and their
 * inline bytes come to at most `maxBytes`; the newest is always kept. A new list is returned.
 */
export function keepShots(
  list: readonly Shot[],
  add: Shot,
  maxPictures = SHEET_PICTURES,
  maxBytes = SHEET_BYTES,
): Shot[] {
  const at = list.findIndex((s) => s.key === add.key);
  const next = at < 0 ? [...list, add] : list.map((s, i) => (i === at ? add : s));
  let total = next.reduce((n, s) => n + bytesOf(s), 0);
  while (next.length > 1 && (next.length > maxPictures || total > maxBytes)) {
    total -= bytesOf(next.shift()!);
  }
  return next;
}

/**
 * A session's pictures in the order they were first seen. A transcript row draws its picture
 * again whenever it comes back on screen, so the same picture is added many times: one still kept
 * is replaced where it stands, and one that fell out stays out. Without that, scrolling back to an
 * old picture would bring it back as the newest and push a newer one out.
 */
export function createShots(maxPictures = SHEET_PICTURES, maxBytes = SHEET_BYTES) {
  let list: Shot[] = [];
  const seen = new Set<string>();
  const see = (key: string) => {
    seen.add(key);
    if (seen.size > SEEN_KEYS) seen.delete(seen.values().next().value!);
  };
  return {
    /** Counts a picture as one that fell out, without its ever being made: newer ones fill the list. */
    skip: see,
    add(shot: Shot): void {
      // Seen and not kept is a picture the bound let go.
      if (seen.has(shot.key) && !list.some((s) => s.key === shot.key)) return;
      see(shot.key);
      list = keepShots(list, shot, maxPictures, maxBytes);
    },
    all: (): readonly Shot[] => list,
  };
}
