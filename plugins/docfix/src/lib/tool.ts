/**
 * What the docfix tool does for a call and what a read of a doc is answered with, over a `Host`:
 * the flow both halves share. A half supplies the session, the clock and what a refresh is.
 */
import type { Host } from "@agents/host/contract.ts";
import {
  docTargets,
  normalizeTarget,
  openQueue,
  plan,
  readReminder,
  type Input,
  type Target,
} from "@agents/docfix/docfix.ts";
import {
  CHANGED,
  confineTarget,
  hasStore,
  isTracked,
  loadAll,
  placeStore,
  removeSuggestion,
  repoRoot,
  saveSuggestion,
  type Versions,
} from "@agents/docfix/store.ts";

export type ToolCall = {
  /** The session's own folder. */
  cwd: string;
  /** An ISO time. */
  now: string;
  /** `<harness>:<session id>`. */
  session: string;
  /** What the model handed over: nothing in it is trusted. */
  input: Input;
};

/** What the model is told; a half shows `ok: false` as an error. */
export type ToolAnswer = { ok: boolean; text: string };

/**
 * Files, changes or removes a suggestion for one call. `file` is the model's: it is made
 * repo-relative (`normalizeTarget` turns away `..` and an absolute path outside the repo), kept
 * inside the checkout once links are followed (`confineTarget`) and must be a file git tracks.
 * The store's place comes from the session's folder, not from the call. A half refreshes its
 * queue when the answer is `ok`.
 */
export async function runTool(host: Host, versions: Versions, call: ToolCall): Promise<ToolAnswer> {
  const fail = (text: string): ToolAnswer => ({ ok: false, text });
  const where = await placeStore(host, call.cwd);
  if (typeof where === "string") return fail(where);
  let target: Target | undefined = call.input.file
    ? normalizeTarget(call.input.file, where.root)
    : undefined;
  if (target?.ok) {
    const leaves = await confineTarget(host, where.root, target.target);
    if (leaves) target = { ok: false, error: leaves };
  }
  if (target?.ok && !(await isTracked(host, where.root, target.target)))
    target = { ok: false, error: `${target.target} is not a file git tracks in this repo` };
  const outcome = plan({
    input: call.input,
    existing: await loadAll(host, versions, where.dir),
    target,
    now: call.now,
    session: call.session,
  });
  if (outcome.kind === "error") return fail(outcome.text);
  if (
    outcome.kind === "write" &&
    !(await saveSuggestion(host, versions, where.dir, outcome.suggestion))
  )
    return fail(CHANGED(outcome.suggestion));
  if (
    outcome.kind === "remove" &&
    !(await removeSuggestion(host, versions, where.dir, outcome.suggestion))
  )
    return fail(CHANGED(outcome.suggestion));
  return { ok: true, text: outcome.text };
}

/** The open suggestions of the checkout, and how many are dismissed; none outside a store. */
export async function loadQueue(host: Host, versions: Versions, cwd: string) {
  const at = await placeStore(host, cwd, false);
  const all = typeof at === "string" ? [] : await loadAll(host, versions, at.dir);
  const open = openQueue(all);
  return { open, dismissed: all.length - open.length, place: at };
}

/**
 * The reminder for docs this session has not read yet, or undefined; only in a checkout with a
 * store (`.agents/store`), so a repository that never kept one is left quiet, and only for what
 * git tracks. `reminded` holds what was said, so each doc is named once per session; never throws.
 */
export async function reminderFor(
  host: Host,
  reminded: Set<string>,
  read: { cwd: string; session: string; paths: readonly string[] },
): Promise<string | undefined> {
  try {
    if (read.paths.length === 0) return undefined;
    const root = await repoRoot(host, read.cwd);
    if (!root || !(await hasStore(host, root))) return undefined;
    const key = (target: string) => `${read.session}\0${target}`;
    const fresh = docTargets(read.paths, read.cwd, root).filter((t) => !reminded.has(key(t)));
    const tracked: string[] = [];
    for (const target of fresh) if (await isTracked(host, root, target)) tracked.push(target);
    for (const target of tracked) reminded.add(key(target));
    return tracked.length > 0 ? readReminder(tracked) : undefined;
  } catch {
    return undefined;
  }
}
