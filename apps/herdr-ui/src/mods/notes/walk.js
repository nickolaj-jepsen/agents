// Generated from packages/runtime/notes/src/walk.ts by apps/herdr-ui/scripts/notes-core.js, with its types stripped:
// that file is the one copy of this logic, and the specs fail when this is out of date.
// Run `pnpm turbo run notes-core --filter=@nickolaj-jepsen/herdr-ui`; don't edit this.
/**
 * The walk over a store's folders, written once: a harness says how a folder is listed, and this
 * decides which folders are gone into and when to stop.
 */
import { isWalked } from "./shelf.js";

/** One entry of a folder as a harness lists it; a link is `other`, and is not followed. */

/** Lists a folder by its path; a folder that cannot be read is an empty one. */

export const WALK_LIMITS = { depth: 8, files: 4000 };

/**
 * Every file under `root`, its path below it and when it was written. Folders are taken a level
 * at a time, so a cut walk has the files nearest the root.
 */
export async function walk(list, root, limits = WALK_LIMITS) {
  const found = [];
  let level = [""];
  for (let depth = 0; depth <= limits.depth && level.length > 0; depth++) {
    const next = [];
    const listed = await Promise.all(
      level.map(async (below) => ({
        below,
        entries: await list(below ? `${root}/${below}` : root).catch(() => []),
      })),
    );
    for (const { below, entries } of listed) {
      for (const entry of entries) {
        const path = below ? `${below}/${entry.name}` : entry.name;
        if (entry.kind === "dir") {
          if (isWalked(entry.name)) next.push(path);
        } else if (entry.kind === "file") {
          if (found.length >= limits.files) return found;
          found.push({ path, mtimeMs: entry.mtimeMs });
        }
      }
    }
    level = next.sort();
  }
  return found;
}
