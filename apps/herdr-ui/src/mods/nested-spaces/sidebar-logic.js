// Small pieces of the sidebar that need no app to run, so they have specs.

export const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const isArray = Array.isArray;
export const isObjectOfObjects = (v) => isObject(v) && Object.values(v).every(isObject);

// A stored value, or `fallback` when it is missing, not JSON, or of the wrong shape.
export function readJSON(storage, key, fallback, shape) {
  try {
    const v = JSON.parse(storage.getItem(key) ?? "null");
    return v !== null && shape(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

// An agent's waiting time starts when Herdr says its state changed; the mod's own clock
// ({ s, at }) only stands in when Herdr has no time (null).
export function waitingSince(agent, stored) {
  return agent.since ?? stored?.at ?? null;
}

// A repo's name: the folder above its `.git`, or above a `.bare` (a bare checkout with
// worktrees beside it), else the folder without a `.git` suffix.
export function repoName(common) {
  const base = (p) => p.replace(/\/+$/, "").split("/").pop();
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
}

// Runs `fn` over `items`, at most `limit` at a time.
export async function atOnce(items, limit, fn) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

// Waits for every promise (so none still holds a slot), then throws the first failure.
export async function all(promises) {
  const done = await Promise.allSettled(promises);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a check that failed leaves: git's own "not a repository" is remembered as no repo;
// anything else keeps the last facts and is asked again.
export function afterFailedCheck(previous, notARepo) {
  return notARepo
    ? { facts: null, unsure: false }
    : { facts: previous === undefined ? null : previous, unsure: true };
}

// Removes what is known about places that are no longer in `keys`.
export function dropGone(keys, ...tables) {
  for (const table of tables)
    for (const k of table instanceof Set ? [...table] : Object.keys(table))
      if (!keys.has(k)) {
        if (table instanceof Set) table.delete(k);
        else delete table[k];
      }
}

// Removes the watched repos (a Map from repo to its pending watch) that no fact uses, and
// returns their watches, for the caller to cancel.
export function dropWatches(watching, used) {
  const dropped = [];
  for (const [repo, w] of watching)
    if (!used.has(repo)) {
      watching.delete(repo);
      dropped.push(w);
    }
  return dropped;
}

// The sidebar list scrolls by direct child (`scroll_to_item`), so each host and repo is a
// child of its own, not nested in a box. `hosts` is, in drawing order, `{ folded, repos:
// [{ spaces: [id] }] }`; the list is the New space button, then per host its header, its
// login note (`note`) and, unless folded, its repos. Returns the index of the child showing
// `spaceId`: its repo, or the host header when the host is folded; -1 when nothing shows it.
export function activeChild(hosts, spaceId) {
  let at = 1;
  for (const host of hosts) {
    if (host.folded) {
      if (host.repos.some((r) => r.spaces.includes(spaceId))) return at;
      at += 1 + (host.note ? 1 : 0);
      continue;
    }
    at += 1 + (host.note ? 1 : 0);
    for (const r of host.repos) {
      if (r.spaces.includes(spaceId)) return at;
      at += 1;
    }
    if (host.loading) at += 1;
  }
  return -1;
}

// The stored order of agent addresses after the one at `from` in `ids` (the rows as shown)
// was dropped at `to`: the shown ones as moved, then whatever was stored for rows not shown.
export function landed(order, ids, from, to) {
  const next = ids.slice();
  const [one] = next.splice(from, 1);
  next.splice(to, 0, one);
  const shown = new Set(next);
  return [...next, ...order.filter((k) => !shown.has(k))];
}
