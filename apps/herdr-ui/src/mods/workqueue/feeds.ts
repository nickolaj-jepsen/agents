// Work queue background feeds, module-level store, and worktree/clone resolution.
import {
  exec,
  home,
  readTextFile,
  spaces,
  type ExecResult,
  type PaneInfo,
  type SpaceInfo,
} from "herdr";
import { writeShared } from "../../shared/bus.ts";
import { homeFolder } from "../../shared/env.ts";
import { checkoutWords, machineFacts, underHome, type MachineFacts } from "../../shared/machine.ts";
import { loadMachine } from "../../shared/machine-load.ts";
import { baseOf as base, within } from "../../shared/platform.ts";
import { windowsHere } from "../../shared/windows.ts";
import {
  build,
  needs,
  parseClones,
  type GhData,
  type LinearIssueNode,
  type WorkCard,
  type WorkTabs,
} from "./queue.ts";

export type FeedKind = "gh" | "linear" | "clones";

export const EVERY: Record<FeedKind, number> = { gh: 120000, linear: 300000, clones: 600000 };

const PR = `
  number title url isDraft createdAt updatedAt headRefName additions deletions mergeable reviewDecision
  repository { nameWithOwner owner { login } }
  author { login }
  reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login } ... on Team { slug } } } }
  latestReviews(first: 20) { totalCount nodes { state } }
  reviewThreads(first: 30) { nodes { isResolved } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
  timelineItems(last: 8, itemTypes: [REVIEW_REQUESTED_EVENT, PULL_REQUEST_REVIEW, READY_FOR_REVIEW_EVENT]) {
    nodes { __typename
      ... on ReviewRequestedEvent { createdAt requestedReviewer { __typename ... on User { login } } }
      ... on PullRequestReview { submittedAt }
      ... on ReadyForReviewEvent { createdAt } }
  }`;
const GH_QUERY = `query {
  viewer { login }
  direct: search(query: "is:pr is:open archived:false user-review-requested:@me", type: ISSUE, first: 50) { nodes { ... on PullRequest { ${PR} } } }
  review: search(query: "is:pr is:open archived:false review-requested:@me", type: ISSUE, first: 50) { nodes { ... on PullRequest { ${PR} } } }
  mine: search(query: "is:pr is:open archived:false author:@me", type: ISSUE, first: 60) { nodes { ... on PullRequest { ${PR} } } }
}`;
const LINEAR_QUERY = `query {
  viewer { assignedIssues(first: 100, filter: { state: { type: { in: ["triage", "unstarted", "started"] } } }) {
    nodes { identifier title url priority branchName updatedAt state { name type } attachments(first: 10) { nodes { url } } }
  } }
}`;

const clonesScript = (
  checkouts: readonly string[],
): string => `for d in ${checkoutWords(checkouts)}; do
  d=\${d%/}; [ -e "$d/.git" ] || continue
  u=$(git -C "$d" remote get-url origin 2>/dev/null) && printf '%s\\t%s\\n' "$d" "$u"
done`;

export const lastLine = (r: ExecResult, what: string): string =>
  (r.stderr || r.stdout || `${what} failed`).trim().split("\n").pop() ?? `${what} failed`;
export const errorMessage = (e: unknown): string =>
  String((e as { message?: unknown })?.message ?? e);

export interface WorkStore {
  gh: GhData | null;
  linear: LinearIssueNode[] | null;
  clones: Record<string, string[]> | null;
  errors: Partial<Record<FeedKind, string | null>>;
  at: Partial<Record<FeedKind, number>>;
  busy: Partial<Record<FeedKind, Promise<void> | null>>;
  machine: MachineFacts;
  homes: Record<string, string>;
  tabs: WorkTabs;
  rev: string | null;
  feeding: boolean;
}

// Shared by every copy of this source version (a save starts a fresh one).
export const store: WorkStore = {
  gh: null,
  linear: null,
  clones: null,
  errors: {},
  at: {},
  busy: {},
  machine: machineFacts(),
  homes: {},
  tabs: build(null, null, Date.now()),
  rev: null,
  feeding: false,
};

const machine = async (): Promise<MachineFacts> => (store.machine = await loadMachine());

const LOADERS: Record<FeedKind, () => Promise<void>> = {
  async gh() {
    const { homeMachine: on } = await machine();
    const r = await exec("gh", ["api", "graphql", "-f", `query=${GH_QUERY}`], {
      on,
      timeout: 90000,
    });
    if (r.code !== 0) throw new Error(lastLine(r, "gh api"));
    const j = JSON.parse(r.stdout) as { data?: GhData; errors?: { message?: string }[] };
    if (!j.data) throw new Error(j.errors?.[0]?.message ?? "GitHub returned no data");
    store.gh = j.data;
  },
  async linear() {
    const { linearKeyFile, homeMachine: on } = await machine();
    const file = underHome(linearKeyFile, await homeFolder(on, store.homes));
    const key = (await readTextFile(file, { on }).catch(() => null))?.trim();
    if (!key) {
      store.linear = null;
      return;
    }
    const res = await fetch("https://api.linear.app/graphql", {
      method: "POST",
      // Personal API keys go in raw; Linear rejects them with a Bearer prefix.
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({ query: LINEAR_QUERY }),
    });
    const j = JSON.parse(await res.text()) as {
      data?: { viewer: { assignedIssues: { nodes: LinearIssueNode[] } } };
      errors?: { message?: string }[];
    };
    if (!j.data) throw new Error(j.errors?.[0]?.message ?? `Linear answered ${res.status}`);
    store.linear = j.data.viewer.assignedIssues.nodes;
  },
  async clones() {
    const { checkouts, homeMachine: on } = await machine();
    if (!on && windowsHere()) {
      store.clones = {};
      return;
    }
    await homeFolder(on, store.homes);
    const r = await exec("sh", ["-c", clonesScript(checkouts)], { on, timeout: 20000 });
    store.clones = parseClones(r.stdout);
  },
};

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Rebuilds cards and publishes to `shared("workqueue")` when anything shown changed. */
export function publish(): void {
  store.tabs = build(store.gh, store.linear, Date.now(), store.machine.workOrg);
  const shown = [store.tabs.work, store.tabs.personal].flatMap((t) =>
    [...t.review, ...t.mine, ...t.dormant, ...t.linear].map((c: WorkCard) => [
      c.key,
      c.highlight,
      c.who,
      c.signals,
      c.title,
    ]),
  );
  const rev = hash(JSON.stringify([shown, store.errors, store.machine.problems]));
  if (rev === store.rev) return;
  store.rev = rev;
  writeShared("workqueue", {
    work: needs(store.tabs.work),
    personal: needs(store.tabs.personal),
    rev,
  });
}

/** Loads one source unless already loading; resolves when finished. */
export function refresh(kind: FeedKind): Promise<void> {
  store.busy[kind] ??= LOADERS[kind]()
    .then(
      () => {
        store.errors[kind] = null;
        store.at[kind] = Date.now();
      },
      (e: unknown) => {
        store.errors[kind] = errorMessage(e);
      },
    )
    .finally(() => {
      store.busy[kind] = null;
      publish();
    });
  return store.busy[kind]!;
}

/** Finds an already-open space working on `card`'s branch in one of its repo's checkouts. */
export function spaceFor(
  card: WorkCard,
  ps: readonly PaneInfo[],
): { space: SpaceInfo; cwd: string } | null {
  if (!card.branch) return null;
  const roots = card.repo ? (store.clones?.[card.repo] ?? []) : null;
  const on = store.machine.homeMachine;
  const trees = `${on ? store.homes[on] : home()}/worktrees`;
  const under = (cwd: string) =>
    !roots || roots.some((r) => within(cwd, r) || within(cwd, `${trees}/${base(r)}`));
  for (const s of spaces()) {
    if ((s.machine ?? null) !== on) continue;
    const ids = new Set(s.tabs.map((c) => c.id));
    const p = ps.find((p) => ids.has(p.tab) && p.branch === card.branch && p.cwd && under(p.cwd));
    if (p?.cwd) return { space: s, cwd: p.cwd };
  }
  return null;
}

/** Creates or reopens the worktree for `card` inside `repo` via `wt`. */
export async function worktree(card: WorkCard, repo: string): Promise<string> {
  const on = store.machine.homeMachine;
  const sh = (cmd: string, args: string[], timeout = 20000) =>
    exec(cmd, args, { cwd: repo, on, timeout });
  const ok = (r: ExecResult, what: string) => {
    if (r.code !== 0) throw new Error(lastLine(r, what));
    return r;
  };
  const list = await sh("wt", ["list", "--json"]).catch(() => null);
  if (list?.code === 0) {
    const parsed = JSON.parse(list.stdout) as {
      repos?: { worktrees?: { branch: string; open: boolean; path: string }[] }[];
    };
    const trees = parsed.repos?.[0]?.worktrees ?? [];
    const open = trees.find((w) => w.branch === card.branch && w.open);
    if (open) return open.path;
  }
  const pr = card.kind === "linear" ? (card.pr?.open ? card.pr.number : null) : card.number;
  const has =
    (await sh("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${card.branch}`])).code === 0;
  if (pr && !has)
    ok(
      await sh("git", ["fetch", "--quiet", "origin", `pull/${pr}/head:${card.branch}`], 60000),
      "git fetch",
    );
  const r = ok(await sh("wt", ["new", card.branch!], 120000), "wt new");
  return r.stdout.trim().split("\n").pop() ?? "";
}

/** The clones a Linear issue may belong to: the work organisation's, or all with none named. */
export const workClones = (): { repo: string; path: string }[] =>
  Object.entries(store.clones ?? {})
    .filter(([repo]) => {
      const org = store.machine.workOrg;
      return org === null || repo.startsWith(`${org}/`);
    })
    .map(([repo, paths]) => ({ repo, path: paths[0]! }))
    .sort((a, b) => a.repo.localeCompare(b.repo));
