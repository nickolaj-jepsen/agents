// Pure sidebar projection: maps Herdr's spaces, panes, agents, terminals and git facts into
// ordered repo cards, checkouts, agent trees, shells, settled rows, and who needs attention.
import type { AgentInfo, PaneInfo, SpaceInfo } from "herdr";
import type { RecentRepo } from "../../shared/bus.ts";
import { baseOf as base } from "../../shared/platform.ts";
import { childrenOf } from "./child-row.ts";
import {
  finishedBg,
  foldedLast,
  isHelper,
  ranked,
  statusOf,
  waitingSince,
} from "./sidebar-logic.ts";
import type {
  AgentNode,
  CheckoutModel,
  GitFacts,
  MachineInfo,
  PlaceRef,
  RepoModel,
  SidebarAgent,
  SidebarModel,
  SidebarTerminal,
  StatusSince,
} from "./types.ts";

// A space waits this long for its git before it shows, so a worktree appears on its
// repo's rail instead of jumping there.
export const SETTLE_IN = 1500;

/** Where a space is now: its first terminal's live folder, else where it was made. */
export function place(s: SpaceInfo, ps: readonly PaneInfo[]): string {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

export const where = (s: SpaceInfo, ps: readonly PaneInfo[]): string =>
  JSON.stringify([s.machine ?? null, place(s, ps)]);

export function rebuiltMachine(machine: MachineInfo | null | undefined): boolean {
  return (
    machine?.state === "unreachable" &&
    /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "")
  );
}

export interface BuildModelInput {
  now: number;
  spaces: readonly SpaceInfo[];
  panes: readonly PaneInfo[];
  agents: readonly AgentInfo[];
  terminals: readonly SidebarTerminal[];
  git: Record<string, GitFacts | null>;
  seen: Record<string, number>;
  expired: ReadonlySet<string>;
  since: Record<string, StatusSince>;
  foldedRepos: ReadonlySet<string>;
  openedRepos: ReadonlySet<string>;
  repoOrder: readonly string[];
  checkoutOrder: Record<string, string[]>;
  agentOrder: readonly string[];
}

interface RepoDraft {
  id: string;
  name: string;
  machine: string | null;
  target: string;
  checkouts: Map<string, CheckoutModel>;
}

/** Projects live Herdr state + cached git facts into the sidebar's structured model. */
export function buildSidebarModel(input: BuildModelInput): SidebarModel {
  const {
    now,
    spaces: sp,
    panes: ps,
    agents: list,
    terminals: all,
    git,
    seen,
    expired,
    since,
    foldedRepos,
    openedRepos,
    repoOrder,
    checkoutOrder,
    agentOrder,
  } = input;

  const listed = new Map(list.map((a) => [a.address, a]));
  const term = new Map(all.map((k) => [k.address, k]));
  const tabs = new Map(sp.flatMap((s) => s.tabs.map((tab) => [tab.id, tab])));
  const children = new Map<string, SidebarTerminal[]>();
  for (const k of all) {
    if (k.state !== "live" || !k.parent || finishedBg(k) || expired.has(k.address)) continue;
    const bucket = children.get(k.parent);
    if (bucket) bucket.push(k);
    else children.set(k.parent, [k]);
  }
  const nested = new Set<string>();
  const markNested = (address: string, seenIds = new Set<string>()) => {
    if (seenIds.has(address)) return;
    seenIds.add(address);
    for (const k of children.get(address) ?? []) {
      nested.add(k.address);
      markNested(k.address, seenIds);
    }
  };
  list.forEach((a) => markNested(a.address));

  const drafts = new Map<string, RepoDraft>();
  const placeOf = new Map<string, { repoId: string; checkout: CheckoutModel }>();
  const visited = new Set<string>();

  const tree = (a: SidebarAgent, depth: number): AgentNode => {
    visited.add(a.address);
    const tInfo = term.get(a.address);
    const enriched: SidebarAgent = {
      ...a,
      labels: tInfo?.labels ?? a.labels,
      report: tInfo?.report ?? a.report,
    };
    const kidsInfo = childrenOf(enriched);
    const node: AgentNode = {
      a: enriched,
      depth,
      helpers: [],
      kids: [],
      children: kidsInfo.children,
      more: kidsInfo.more,
    };
    for (const k of children.get(a.address) ?? []) {
      if (visited.has(k.address)) continue;
      const kid: SidebarAgent = {
        ...(k as unknown as AgentInfo),
        ...listed.get(k.address),
        labels: k.labels,
        report: k.report,
      };
      if (isHelper(kid)) {
        visited.add(k.address);
        node.helpers.push(k);
      } else node.kids.push(tree(kid, depth + 1));
    }
    return node;
  };

  const slot = (s: SpaceInfo, cwd: string) => {
    const g = git[JSON.stringify([s.machine ?? null, cwd])] ?? null;
    const id = g?.repo ?? JSON.stringify([s.machine ?? null, cwd || s.id]);
    let draft = drafts.get(id);
    if (!draft) {
      draft = {
        id,
        name: g?.name ?? (base(cwd) || s.name),
        machine: s.machine ?? null,
        target: s.id,
        checkouts: new Map(),
      };
      drafts.set(id, draft);
    }
    const key = g?.top ?? cwd ?? "";
    let checkout = draft.checkouts.get(key);
    if (!checkout) {
      checkout = {
        key: JSON.stringify([s.machine ?? null, key]),
        top: key,
        git: g,
        space: s.id,
        spaces: [],
        rows: [],
        shells: [],
        settled: [],
      };
      draft.checkouts.set(key, checkout);
    }
    if (!checkout.spaces.includes(s.id)) checkout.spaces.push(s.id);
    return { repoId: id, checkout };
  };

  let waiting = false;
  for (const s of sp) {
    const home = place(s, ps);
    if (!(where(s, ps) in git) && now - (seen[s.id] ?? 0) < SETTLE_IN) {
      waiting = true;
      continue;
    }
    const ids = new Set(s.tabs.map((tab) => tab.id));
    for (const a of list) {
      if (a.space !== s.id || nested.has(a.address) || visited.has(a.address)) continue;
      const cwd = ps.find((p) => p.terminal === a.address)?.cwd || home;
      const at = slot(s, cwd);
      if (tabs.get(a.tab)?.settled) at.checkout.settled.push(a);
      else {
        const node = tree(a, 1);
        at.checkout.rows.push(node);
        const walk = (n: AgentNode) => {
          placeOf.set(n.a.address, at);
          n.kids.forEach(walk);
        };
        walk(node);
      }
      placeOf.set(a.address, at);
    }
    for (const p of ps) {
      if (!ids.has(p.tab) || !p.terminal || listed.has(p.terminal)) continue;
      const tab = tabs.get(p.tab);
      slot(s, p.cwd || home).checkout.shells.push({
        ...p,
        space: s.id,
        tabName: tab?.named ? tab.name : "",
        opened: term.get(p.terminal)?.created_ms ?? null,
      });
    }
  }

  const hosts = new Map<string | null, RepoModel[]>();
  const finalRepos = new Map<string, RepoModel>();
  for (const draft of drafts.values()) {
    const checkouts = [...draft.checkouts.values()];
    // As dragged, else the main checkout first, then worktrees as they first appear.
    checkouts.sort((a, b) => Number(Boolean(a.git?.linked)) - Number(Boolean(b.git?.linked)));
    ranked(checkouts, checkoutOrder[draft.id], (c) => c.key);
    for (const c of checkouts) ranked(c.rows, agentOrder, (n) => n.a.address);
    const counts: Record<string, number> = {};
    const count = (n: AgentNode) => {
      const s = statusOf(n.a.status);
      counts[s] = (counts[s] ?? 0) + 1;
      n.kids.forEach(count);
    };
    for (const c of checkouts) c.rows.forEach(count);
    const agentCount = checkouts.reduce((sum, c) => sum + c.rows.length, 0);
    const shellCount = checkouts.reduce((sum, c) => sum + c.shells.length, 0);
    const repo: RepoModel = {
      id: draft.id,
      name: draft.name,
      machine: draft.machine,
      target: draft.target,
      checkouts,
      counts,
      agents: agentCount,
      shells: shellCount,
      folded:
        foldedRepos.has(draft.id) || (!agentCount && !shellCount && !openedRepos.has(draft.id)),
    };
    finalRepos.set(repo.id, repo);
    const hostList = hosts.get(repo.machine);
    if (hostList) hostList.push(repo);
    else hosts.set(repo.machine, [repo]);
  }

  for (const hostRepos of hosts.values()) ranked(hostRepos, repoOrder, (r) => r.id);
  // This computer's first, then by machine, unless dragged: one list, whatever the machine.
  const names = [...hosts.keys()].sort((a, b) =>
    a === null ? -1 : b === null ? 1 : a.localeCompare(b),
  );
  const flat = ranked(
    names.flatMap((name) => hosts.get(name) ?? []),
    repoOrder,
    (r) => r.id,
  );

  const needs = list
    .filter((a) => {
      const s = statusOf(a.status);
      const k = term.get(a.address) ?? a;
      return (
        (s === "blocked" || s === "done") &&
        !isHelper(k) &&
        !isHelper(a) &&
        !tabs.get(a.tab)?.settled
      );
    })
    .map((a) => {
      const ref = placeOf.get(a.address);
      const resolvedPlace: PlaceRef | undefined =
        ref && finalRepos.has(ref.repoId)
          ? { repo: finalRepos.get(ref.repoId)!, checkout: ref.checkout }
          : undefined;
      return {
        a: {
          ...a,
          labels: term.get(a.address)?.labels,
          report: term.get(a.address)?.report,
        },
        s: statusOf(a.status),
        at: waitingSince(a, since[a.address]) ?? now,
        place: resolvedPlace,
      };
    })
    .sort((x, y) => (x.s === y.s ? x.at - y.at : x.s === "blocked" ? -1 : 1));

  // `ids` is the order without folding, which a drag changes and an opened repo goes back to.
  return { hosts, repos: foldedLast(flat), ids: flat.map((r) => r.id), needs, waiting };
}

/** Computes the updated `repos.recent` list when the open set of repositories changes. */
export function computeRecentRepos({
  hosts,
  previousKey,
  existing,
  hasSpaces,
  now,
}: {
  hosts: ReadonlyMap<string | null, readonly RepoModel[]>;
  previousKey: string;
  existing: readonly RecentRepo[];
  hasSpaces: boolean;
  now: number;
}): { key: string; next: RecentRepo[] } | null {
  const open = new Set<string>();
  for (const repos of hosts.values())
    for (const r of repos) {
      const dir = r.checkouts.find((c) => c.git)?.git?.repo;
      if (!dir) continue;
      const [, common] = JSON.parse(dir) as [string | null, string];
      if (common.endsWith("/.git")) open.add(JSON.stringify([r.machine, common.slice(0, -5)]));
    }
  const key = [...open].sort().join("\n");
  if (key === previousKey || !hasSpaces) return null;
  const before = new Set(previousKey ? previousKey.split("\n") : []);
  const byKey = new Map(
    existing
      .filter((r) => Boolean(r?.folder))
      .map((r) => [JSON.stringify([r.machine ?? null, r.folder]), r]),
  );
  for (const k of new Set([...open, ...before])) {
    if (!k) continue;
    const [machine, folder] = JSON.parse(k) as [string | null, string];
    byKey.set(k, { machine, folder, at: now, open: open.has(k) });
  }
  for (const [k, r] of byKey) if (!open.has(k) && r.open) byKey.set(k, { ...r, open: false });
  const next = [...byKey.values()].sort((a, b) => b.at - a.at).slice(0, 60);
  return { key, next };
}
