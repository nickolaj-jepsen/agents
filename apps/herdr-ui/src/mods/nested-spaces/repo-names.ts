// Spaces go by their repo. Herdr calls a space nobody named after its first terminal's
// checkout, which in a worktree is the branch's folder, and its other clients (the phone
// app) show that stored name. So a space whose checkout is in a repo is renamed to the
// repo, and `given` remembers the names given here: a name someone else gave stays.
//
// `repoOf(space)`: the repo's name, null when it is no repo, undefined when not known yet.
// `given`: space id -> { name, day } from the last call. Returns the renames to run and
// the new `given`. A space not listed keeps its entry (its machine may be away) for KEEP
// days after it was last seen.
const DAY = 86400000;
const KEEP = 30;

export interface GivenSpaceName {
  name: string;
  day: number;
}

export interface SpaceRename {
  id: string;
  name: string;
}

export interface RenameSpaceLike {
  id: string;
  name: string;
  named: boolean;
}

export function repoNames<S extends RenameSpaceLike>(
  spaces: readonly S[],
  repoOf: (space: S) => string | null | undefined,
  given: Record<string, GivenSpaceName>,
  now: number,
): { renames: SpaceRename[]; given: Record<string, GivenSpaceName> } {
  const day = Math.floor(now / DAY);
  const renames: SpaceRename[] = [];
  const next: Record<string, GivenSpaceName> = {};
  for (const [id, g] of Object.entries(given)) if (day - g.day <= KEEP) next[id] = g;
  for (const s of spaces) {
    const mine = s.named && given[s.id]?.name === s.name;
    delete next[s.id];
    if (s.named && !mine) continue;
    const want = repoOf(s);
    if (want === undefined) {
      if (mine) next[s.id] = { name: s.name, day };
    } else if (want === null) {
      if (mine) renames.push({ id: s.id, name: "" });
    } else if (s.name !== want) {
      renames.push({ id: s.id, name: want });
      next[s.id] = { name: want, day };
    } else if (mine) next[s.id] = { name: want, day };
  }
  return { renames, given: next };
}
