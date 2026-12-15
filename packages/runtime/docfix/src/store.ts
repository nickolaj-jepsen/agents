/**
 * Where a checkout's suggestions live and the file IO on them, over a `Host`:
 * `<repo>/.agents/store/docfix/`, shared by every worktree of the repo when the notes plugin links
 * the store, so a gap one worktree hit is in the next one's queue too.
 *
 * A write or a removal lands only while the file stands where this session read it. The version
 * is looked at first and the file is read at it (a miss is a change), and the write is then
 * handed the same version. On Node those are two steps, so a writer between the check and the
 * write is not caught: accepted, the window being the time of one write. The engine checks at
 * the write itself.
 */
import { ABSENT, type Host, type Version } from "@agents/host/contract.ts";
import { fileName, parse, serialize, STORE_DIR, type Suggestion } from "./docfix.ts";

export type Place = { root: string; dir: string };

/** What each suggestion file stood at when it was last read, by path. */
export type Versions = Map<string, Version>;
export const newVersions = (): Versions => new Map();

const GIT_TIMEOUT_MS = 10_000;

/** The words for a write or removal that was refused because the file changed meanwhile. */
export const CHANGED = (s: Suggestion) =>
  `${fileName(s.id)} was changed by another session since it was read; nothing was written, so look again`;

/** An id that is one plain file name's stem: no folder, no `..`. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const isSafeId = (id: string) => SAFE_ID.test(id) && !id.includes("..");

/** The checkout's top level, or undefined outside git. */
export async function repoRoot(host: Host, cwd: string): Promise<string | undefined> {
  const top = await host
    .run(["git", "rev-parse", "--show-toplevel"], { cwd, timeoutMs: GIT_TIMEOUT_MS })
    .catch(() => undefined);
  const root = top?.exitCode === 0 ? top.stdout.trim() : "";
  return root || undefined;
}

/**
 * Whether git tracks `target` (repo-relative) in the checkout at `root`. Git takes the name
 * literally, never as a pathspec, so a glob or `:(top)` names no file; a folder is no tracked file
 * either, as `normalizeTarget` already turns away a trailing `/`.
 */
export async function isTracked(host: Host, root: string, target: string): Promise<boolean> {
  const ls = await host
    .run(["git", "--literal-pathspecs", "ls-files", "--error-unmatch", "--", target], {
      cwd: root,
      timeoutMs: GIT_TIMEOUT_MS,
    })
    .catch(() => undefined);
  return ls?.exitCode === 0;
}

const exists = async (host: Host, path: string) =>
  (await host.stat(path).catch(() => undefined)) !== undefined;

/** Whether the checkout has a store (`.agents/store`): a repository that never kept one is left quiet. */
export const hasStore = (host: Host, root: string) => exists(host, `${root}/.agents/store`);

/**
 * The suggestions folder under the checkout's store, or a sentence for why there is none. It is
 * under the root git names for the session's own folder, never anything the tool was handed;
 * `make` creates the folder when it is missing.
 */
export async function placeStore(host: Host, cwd: string, make = true): Promise<Place | string> {
  const root = await repoRoot(host, cwd);
  if (!root) return "not inside a git repository, so there are no repo docs to file against";
  const store = `${root}/.agents/store`;
  const dir = `${store}/${STORE_DIR}`;
  if (make && !(await exists(host, dir))) {
    const made = await host.run(["mkdir", "-p", "--", dir]).catch(() => undefined);
    if (made?.exitCode !== 0) return `cannot create ${dir}`;
  }
  // `.agents/store` may be a link (it is shared between checkouts); the folder in it may not be.
  const at = await host.stat(dir).catch(() => null);
  if (at === undefined && !make) return { root, dir };
  const base = (await host.stat(store).catch(() => undefined))?.realPath;
  if (!at || !base || at.realPath !== `${base}/${STORE_DIR}`)
    return `${dir} is not a plain folder inside the store, so nothing is filed there`;
  return { root, dir };
}

/**
 * Every suggestion in the folder, remembering what each file stood at. A file that changes
 * between the look and the read is a miss, not a lost update, and is left out; so is a suggestion
 * whose id is no plain file name, which a save could not address.
 */
export async function loadAll(host: Host, versions: Versions, dir: string): Promise<Suggestion[]> {
  const entries = await host.list(dir).catch(() => []);
  const loaded = await Promise.all(
    entries
      .filter((entry) => entry.kind === "file" && entry.name.endsWith(".md"))
      .map(async (entry) => {
        const path = `${dir}/${entry.name}`;
        const at = await host.stat(path, { version: true }).catch(() => undefined);
        if (at?.version === undefined) return null;
        const text = await host.read(path, { version: at.version }).catch(() => undefined);
        if (text === undefined) {
          versions.delete(path);
          return null;
        }
        versions.set(path, at.version);
        const s = parse(text);
        return s && isSafeId(s.id) ? s : null;
      }),
  );
  return loaded.filter((s): s is Suggestion => s !== null);
}

function pathOf(dir: string, s: Suggestion) {
  if (!isSafeId(s.id)) throw new Error(`${JSON.stringify(s.id)} is no suggestion id`);
  return `${dir}/${fileName(s.id)}`;
}

/** False when another session changed the file since it was read: nothing is written then. */
export async function saveSuggestion(
  host: Host,
  versions: Versions,
  dir: string,
  s: Suggestion,
): Promise<boolean> {
  const path = pathOf(dir, s);
  const done = await host.write(path, serialize(s), { version: versions.get(path) ?? ABSENT });
  if (!done) return false;
  const now = await host.stat(path, { version: true }).catch(() => undefined);
  if (now?.version !== undefined) versions.set(path, now.version);
  else versions.delete(path);
  return true;
}

/** False when another session changed the file since it was read: it is left as it is then. */
export async function removeSuggestion(
  host: Host,
  versions: Versions,
  dir: string,
  s: Suggestion,
): Promise<boolean> {
  const path = pathOf(dir, s);
  const done = await host.remove(path, { version: versions.get(path) ?? ABSENT });
  if (done) versions.delete(path);
  return done;
}

/**
 * A sentence when `target` (repo-relative, already free of `..`) does not stay inside the
 * checkout: where it lands, every link followed, or where its nearest folder does for a file that
 * is not there yet, must be the repository's own real path or under it. `write` and `read` follow
 * links, so the names are not enough. A host that cannot say where a path lands refuses.
 */
export async function confineTarget(
  host: Host,
  root: string,
  target: string,
): Promise<string | undefined> {
  const leaves = `${target} leaves the repo`;
  const base = (await host.stat(root).catch(() => undefined))?.realPath;
  if (!base) return leaves;
  // Only a path that is really absent (`stat` answers undefined) lets the walk go up; a stat that
  // throws, or a dangling link, refuses.
  const parts = target.split("/");
  while (parts.length > 0) {
    const at = await host.stat(`${root}/${parts.join("/")}`).catch(() => null);
    if (at === null) return leaves;
    if (at) {
      const real = at.realPath;
      const inside = real !== undefined && (real === base || real.startsWith(`${base}/`));
      return inside ? undefined : leaves;
    }
    parts.pop();
  }
  // Nothing of it is there: its nearest folder is the checkout's top, whose path was checked.
  return undefined;
}
