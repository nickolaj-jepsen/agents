// Small pieces of the sidebar that need no app to run, so they have specs.
import type { Color } from "gpui-kit";
import {
  isArray,
  isObject,
  isObjectOfObjects,
  readStorage,
  type StorageLike,
} from "../../shared/storage.ts";

export { isArray, isObject, isObjectOfObjects };

// A stored value, or `fallback` when it is missing, not JSON, or of the wrong shape.
export function readJSON<T>(
  storage: Pick<StorageLike, "getItem">,
  key: string,
  fallback: T,
  shape: (v: unknown) => boolean,
): T {
  return readStorage(storage, key, fallback, shape);
}

// An agent's waiting time starts when Herdr says its state changed; the mod's own clock
// ({ s, at }) only stands in when Herdr has no time (null).
export function waitingSince(
  agent: { since?: number | null },
  stored?: { s?: string; at?: number } | null,
): number | null {
  return agent.since ?? stored?.at ?? null;
}

// A repo's name: the folder above its `.git`, or above a `.bare` (a bare checkout with
// worktrees beside it), else the folder without a `.git` suffix.
export function repoName(common: string): string {
  const base = (p: string): string => p.replace(/\/+$/, "").split("/").pop() ?? "";
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
}

// Runs `fn` over `items`, at most `limit` at a time.
export async function atOnce<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        if (item !== undefined) await fn(item);
      }
    }),
  );
}

// Waits for every promise (so none still holds a slot), then throws the first failure.
export async function all<T extends readonly Promise<unknown>[]>(
  promises: T,
): Promise<{ [K in keyof T]: Awaited<T[K]> }> {
  const done = await Promise.allSettled(promises);
  const failed = done.find((d): d is PromiseRejectedResult => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => (d as PromiseFulfilledResult<unknown>).value) as {
    [K in keyof T]: Awaited<T[K]>;
  };
}

// What a check that failed leaves: git's own "not a repository" is remembered as no repo;
// anything else keeps the last facts and is asked again.
export function afterFailedCheck<T>(
  previous: T | undefined,
  notARepo: boolean,
): { facts: T | null; unsure: boolean } {
  return notARepo
    ? { facts: null, unsure: false }
    : { facts: previous === undefined ? null : previous, unsure: true };
}

// Removes what is known about places that are no longer in `keys`.
export function dropGone(
  keys: ReadonlySet<string>,
  ...tables: (Set<string> | Record<string, unknown>)[]
): void {
  for (const table of tables)
    for (const k of table instanceof Set ? [...table] : Object.keys(table))
      if (!keys.has(k)) {
        if (table instanceof Set) table.delete(k);
        else delete table[k];
      }
}

// Removes the watched repos (a Map from repo to its pending watch) that no fact uses, and
// returns their watches, for the caller to cancel.
export function dropWatches<W>(watching: Map<string, W>, used: ReadonlySet<string>): W[] {
  const dropped: W[] = [];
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
export function activeChild(
  repos: readonly { spaces: readonly string[] }[],
  spaceId: string,
  before = 0,
): number {
  const at = repos.findIndex((r) => r.spaces.includes(spaceId));
  return at < 0 ? -1 : before + at;
}

// The stored order of agent addresses after the one at `from` in `ids` (the rows as shown)
// was dropped at `to`: the shown ones as moved, then whatever was stored for rows not shown.
export function landed(
  order: readonly string[],
  ids: readonly string[],
  from: number,
  to: number,
): string[] {
  const next = ids.slice();
  const [one] = next.splice(from, 1);
  if (one !== undefined) next.splice(to, 0, one);
  const shown = new Set(next);
  return [...next, ...order.filter((k) => !shown.has(k))];
}

// Each machine's color, by name (`null` is this computer, `""` in the machine's file): the one the
// file gives it, else the next of `auto` that the file gives no machine, in the order of
// `[null, ...names]`, so a machine left out never wears a color another was given.
export function machineHues<C extends string = Color>(
  names: readonly string[],
  colors: Record<string, string>,
  auto: readonly C[],
): (name: string | null) => C {
  const own = (name: string | null): C | undefined => {
    const key = name ?? "";
    return Object.hasOwn(colors, key) ? (colors[key] as C) : undefined;
  };
  const given = new Set(Object.values(colors));
  const free = auto.filter((c) => !given.has(c));
  const pool = free.length ? free : auto;
  const left = [null, ...names].filter((name) => own(name) === undefined);
  return (name) => own(name) ?? pool[Math.max(0, left.indexOf(name)) % pool.length] ?? auto[0]!;
}

// `a` laid over `b` at strength `p`, as a solid color. Either one not #rrggbb: `a` as it is.
export function mix(a: Color, b: Color, p: number): Color;
export function mix(a: string, b: string | undefined, p: number): string;
export function mix(a: string, b: string | undefined, p: number): string {
  const parse = (c: string | undefined): number[] | false =>
    /^#[0-9a-f]{6}$/i.test(c ?? "") &&
    [1, 3, 5].map((i) => parseInt((c ?? "").slice(i, i + 2), 16));
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return a;
  return `#${x
    .map((v, i) =>
      Math.round(v * p + (y[i] ?? 0) * (1 - p))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

// A span of time spelled out: "24 min", "1 hour", "4 days"; "" under a minute.
export function span(ms: number): string {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const [n, unit] = h < 24 ? [h, "hour"] : [Math.floor(h / 24), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

// The second line of an agent's row: its state and since when, or what it says about it.
export function agentLine({
  status,
  label,
  msg,
  since,
  now,
}: {
  status: string;
  label: string;
  msg?: string | null;
  since: number | null;
  now: number;
}): string {
  if (msg && (status === "blocked" || status === "working")) return msg;
  const time = since === null ? null : span(now - since);
  if (time === null) return label;
  if (status === "working" || status === "blocked") return time ? `${label} · ${time}` : label;
  return `${label} · ${time ? `${time} ago` : "just now"}`;
}

// The repos as listed: the folded ones below the open ones, each kind in the order given.
export const foldedLast = <T extends { folded: boolean }>(repos: readonly T[]): T[] => [
  ...repos.filter((r) => !r.folded),
  ...repos.filter((r) => r.folded),
];

export interface FoldedPart {
  state: string | null;
  text: string;
}

// What a folded repo says of what is inside: who wants something, else how much there is.
// `counts` is agents by state; a part's `state` gives its color.
export function foldedParts(
  counts: Record<string, number>,
  shells: number,
  settled: number,
): FoldedPart[] {
  const loud = (
    [
      ["blocked", counts.blocked === 1 ? "needs you" : "need you"],
      ["done", "finished"],
      ["working", "working"],
    ] as const
  )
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
export function shellName(title: string): string {
  const name = title
    .replace(/\s·\s[~/]\S*$/, "")
    .replace(/^\S+@\S+:\s*(?=[~/])/, "")
    .trim();
  if (/^(\S+\/)?t\d+$/.test(name)) return "";
  return /^[~/]/.test(name) ? "" : name;
}

// A worktree made a moment ago has no commits either, so git calls it landed.
const LEFT_BEHIND = 3600;

interface WtListJson {
  repos: {
    worktrees: {
      open: boolean;
      landed: boolean;
      dirty: boolean;
      idleSeconds: number;
      path: string;
    }[];
  }[];
}

export const STATES = ["blocked", "done", "working", "idle"] as const;
export type AgentStatus = (typeof STATES)[number];
export const statusOf = (s: string | null | undefined): AgentStatus =>
  s === "error"
    ? "blocked"
    : (STATES as readonly string[]).includes(s ?? "")
      ? (s as AgentStatus)
      : "idle";

export interface BgCandidate {
  report?: { app?: string | null } | null;
  app?: string | null;
  agent?: string | null;
  status?: string | null;
  program?: { icon?: string | null; tint?: boolean } | null;
}

export const isBg = (k: BgCandidate | null | undefined): boolean =>
  (k?.report?.app ?? k?.app ?? k?.agent) === "bg";
export const isHelper = isBg;
export const finishedBg = (k: BgCandidate): boolean =>
  isBg(k) && (k.status === "done" || k.status === "idle");
export const failedBg = (k: BgCandidate): boolean => isBg(k) && k.status === "error";

export function ranked<T>(
  list: T[],
  order: readonly string[] | undefined,
  key: (x: T) => string,
): T[] {
  if (!order?.length) return list;
  const at = new Map(order.map((k, i) => [k, i]));
  const rank = (x: T) => at.get(key(x)) ?? order.length;
  const index = new Map(list.map((x, i) => [x, i]));
  return list.sort((a, b) => rank(a) - rank(b) || (index.get(a) ?? 0) - (index.get(b) ?? 0));
}

/** Moves `from` to `to`'s slot in `ids` (for repo/checkout drag reordering). */
export function reorderIds(ids: readonly string[], from: string, to: string): string[] {
  const next = ids.filter((k) => k !== from);
  const at = next.indexOf(to) + (ids.indexOf(from) < ids.indexOf(to) ? 1 : 0);
  next.splice(at, 0, from);
  return next;
}

// How many worktrees `wt list --all --json` says are done with: open, landed, nothing
// uncommitted, untouched for an hour, and not one the sidebar shows (`shown`: their paths).
// null when the output is not that.
export function leftBehind(stdout: string, shown: ReadonlySet<string>): number | null {
  try {
    const { repos } = JSON.parse(stdout) as WtListJson;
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
