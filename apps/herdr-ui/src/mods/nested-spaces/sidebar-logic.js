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

// The sidebar list scrolls by direct child (`scroll_to_item`), so each repo is a child of its
// own, not nested in a box. `repos` is, in drawing order, `[{ spaces: [id] }]`, after `before`
// other children (the machines' notices). Returns the index of the child showing `spaceId`, or -1.
export function activeChild(repos, spaceId, before = 0) {
  const at = repos.findIndex((r) => r.spaces.includes(spaceId));
  return at < 0 ? -1 : before + at;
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

// Each machine's color, by name (`null` is this computer, `""` in the machine's file): the one the
// file gives it, else the next of `auto` that the file gives no machine, in the order of
// `[null, ...names]`, so a machine left out never wears a color another was given.
export function machineHues(names, colors, auto) {
  const own = (name) => {
    const key = name ?? "";
    return Object.hasOwn(colors, key) ? colors[key] : undefined;
  };
  const given = new Set(Object.values(colors));
  const free = auto.filter((c) => !given.has(c));
  const pool = free.length ? free : auto;
  const left = [null, ...names].filter((name) => own(name) === undefined);
  return (name) => own(name) ?? pool[Math.max(0, left.indexOf(name)) % pool.length];
}

// `a` laid over `b` at strength `p`, as a solid color. Either one not #rrggbb: `a` as it is.
export function mix(a, b, p) {
  const parse = (c) =>
    /^#[0-9a-f]{6}$/i.test(c ?? "") && [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const x = parse(a),
    y = parse(b);
  if (!x || !y) return a;
  return `#${x
    .map((v, i) =>
      Math.round(v * p + y[i] * (1 - p))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

// A span of time spelled out: "24 min", "1 hour", "4 days"; "" under a minute.
export function span(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const [n, unit] = h < 24 ? [h, "hour"] : [Math.floor(h / 24), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

// The second line of an agent's row: its state and since when, or what it says about it.
export function agentLine({ status, label, msg, since, now }) {
  if (msg && (status === "blocked" || status === "working")) return msg;
  const time = since === null ? null : span(now - since);
  if (time === null) return label;
  if (status === "working" || status === "blocked") return time ? `${label} · ${time}` : label;
  return `${label} · ${time ? `${time} ago` : "just now"}`;
}

// The repos as listed: the folded ones below the open ones, each kind in the order given.
export const foldedLast = (repos) => [
  ...repos.filter((r) => !r.folded),
  ...repos.filter((r) => r.folded),
];

// What a folded repo says of what is inside: who wants something, else how much there is.
// `counts` is agents by state; a part's `state` gives its color.
export function foldedParts(counts, shells, settled) {
  const loud = [
    ["blocked", counts.blocked === 1 ? "needs you" : "need you"],
    ["done", "finished"],
    ["working", "working"],
  ]
    .filter(([state]) => counts[state])
    .map(([state, words]) => ({ state, text: `${counts[state]} ${words}` }));
  if (loud.length) return loud;
  const text = [
    counts.idle && `${counts.idle} idle`,
    shells && `${shells} shell${shells === 1 ? "" : "s"}`,
    settled && `${settled} settled`,
  ]
    .filter(Boolean)
    .join(", ");
  return text ? [{ state: null, text }] : [];
}

// A shell's title without the folder fish puts after the command, or bash's user@host: before
// one; "" when that leaves only a path, or Herdr's own address for it (t5, dev/t8).
export function shellName(title) {
  const name = title
    .replace(/\s·\s[~/]\S*$/, "")
    .replace(/^\S+@\S+:\s*(?=[~/])/, "")
    .trim();
  if (/^(\S+\/)?t\d+$/.test(name)) return "";
  return /^[~/]/.test(name) ? "" : name;
}

// A worktree made a moment ago has no commits either, so git calls it landed.
const LEFT_BEHIND = 3600;

// How many worktrees `wt list --all --json` says are done with: open, landed, nothing
// uncommitted, untouched for an hour, and not one the sidebar shows (`shown`: their paths).
// null when the output is not that.
export function leftBehind(stdout, shown) {
  try {
    const { repos } = JSON.parse(stdout);
    return repos
      .flatMap((r) => r.worktrees)
      .filter(
        (w) =>
          w.open &&
          w.landed &&
          w.dirty === false &&
          w.idleSeconds > LEFT_BEHIND &&
          !shown.has(w.path),
      ).length;
  } catch {
    return null;
  }
}
