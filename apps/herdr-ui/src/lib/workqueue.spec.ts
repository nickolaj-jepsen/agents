import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POLL, startFeeds } from "../mods/workqueue/pause.js";
import {
  agentCalls,
  build,
  mineReason,
  needs,
  parseClones,
  task,
  workingMs,
} from "../mods/workqueue/queue.js";

// What this spec reads of a card: `queue.js` is plain JavaScript, which Herdr loads as it is, so
// its cards are inferred loosely and the spec names the fields it looks at.
type Card = { id: string; team: boolean; branch: string | null; who: string | null };
type Tab = Record<"review" | "mine" | "dormant" | "linear", Card[]>;
type Tabs = Record<"work" | "personal", Tab>;

/** The nth card of a section, which is there: a section's length is asserted before it is read. */
const at = <T>(cards: T[], n = 0): T => cards[n] as T;

const DAY = 86400000;
// Local Wednesday noon, and the Monday noon after the weekend.
const wed = new Date(2026, 10, 25, 12).getTime();
const mon = new Date(2026, 10, 30, 12).getTime();

const pr = (over: Record<string, unknown> = {}) => ({
  number: 1,
  title: "t",
  url: `https://github.com/o/r/pull/${over.number ?? 1}`,
  isDraft: false,
  createdAt: new Date(wed - 20 * DAY).toISOString(),
  updatedAt: new Date(wed).toISOString(),
  headRefName: "b",
  additions: 1,
  deletions: 0,
  mergeable: "MERGEABLE",
  reviewDecision: null,
  repository: { nameWithOwner: "acme/r", owner: { login: "acme" } },
  author: { login: "me" },
  reviewRequests: { nodes: [] },
  latestReviews: { totalCount: 0, nodes: [] },
  reviewThreads: { nodes: [] },
  commits: { nodes: [] },
  timelineItems: { nodes: [] },
  ...over,
});

test("weekends don't count toward waiting", () => {
  expect(workingMs(wed, mon)).toBe(3 * DAY);
  const sat = new Date(2026, 10, 28, 9).getTime();
  expect(workingMs(sat, sat + DAY)).toBe(0);
});

test("conflicts and failing CI come before review state", () => {
  const failing = { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] };
  expect(mineReason(pr({ mergeable: "CONFLICTING", commits: failing }), wed)?.why).toBe("conflict");
  expect(mineReason(pr({ commits: failing, reviewDecision: "CHANGES_REQUESTED" }), wed)?.why).toBe(
    "ci",
  );
  expect(mineReason(pr({ reviewDecision: "APPROVED" }), wed)?.why).toBe("ready");
});

test("a pending review shows only after 3 working days", () => {
  const asked = (at: number) =>
    pr({
      reviewRequests: { nodes: [{ requestedReviewer: { login: "a" } }] },
      timelineItems: {
        nodes: [{ __typename: "ReviewRequestedEvent", createdAt: new Date(at).toISOString() }],
      },
    });
  // Friday to Wednesday is 3 working days: not yet.
  expect(mineReason(asked(wed - 5 * DAY), wed)).toBeNull();
  expect(mineReason(asked(wed - 6 * DAY), wed)?.why).toBe("pending");
});

test("drafts and PRs without reviewers are stuck once quiet", () => {
  expect(mineReason(pr({ isDraft: true }), wed + DAY)).toBeNull();
  expect(mineReason(pr({ isDraft: true }), mon + 2 * DAY)?.text).toBe("Stuck · draft");
  expect(mineReason(pr(), mon + 2 * DAY)?.text).toBe("Stuck · no reviewers");
});

test("PRs split into Work and Personal by owner, old ones fold as dormant", () => {
  const personal = pr({
    number: 2,
    mergeable: "CONFLICTING",
    repository: { nameWithOwner: "me/x", owner: { login: "me" } },
  });
  const old = pr({ number: 3, isDraft: true, updatedAt: new Date(wed - 40 * DAY).toISOString() });
  const review = pr({
    number: 4,
    author: { login: "else" },
    reviewRequests: { nodes: [{ requestedReviewer: { login: "me" } }] },
  });
  const tabs = build(
    {
      viewer: { login: "me" },
      direct: { nodes: [review] },
      review: { nodes: [review] },
      mine: { nodes: [personal, old] },
    },
    null,
    wed,
    "acme",
  ) as Tabs;
  expect(tabs.personal.mine.length).toBe(1);
  expect(tabs.work.dormant.length).toBe(1);
  expect(tabs.work.review.length).toBe(1);
  expect(at(tabs.work.review).team).toBe(false);
  expect(needs(tabs.work)).toBe(1);
});

test("with no work organisation named, every PR is Work", () => {
  const other = pr({
    number: 2,
    mergeable: "CONFLICTING",
    repository: { nameWithOwner: "me/x", owner: { login: "me" } },
  });
  const gh = {
    viewer: { login: "me" },
    mine: { nodes: [pr({ number: 1, mergeable: "CONFLICTING" }), other] },
  };
  const none = build(gh, null, wed) as Tabs;
  expect(none.work.mine.length + none.work.dormant.length).toBe(2);
  expect(none.personal.mine.length + none.personal.dormant.length).toBe(0);
  // Named, the split is by owner, whoever the organisation is.
  const mine = build(gh, null, wed, "me") as Tabs;
  expect(mine.personal.mine.length + mine.personal.dormant.length).toBe(1);
  expect(mine.work.mine.length + mine.work.dormant.length).toBe(1);
});

test("Linear issues sort started first, then by priority, and pick up an open PR", () => {
  const open = pr({ number: 9, headRefName: "feat/x" });
  const issue = (id: string, type: string, priority: number, attachments: string[] = []) => ({
    identifier: id,
    title: id,
    url: `https://linear.app/x/${id}`,
    priority,
    branchName: `nij/${id}`,
    updatedAt: new Date(wed).toISOString(),
    state: { name: type, type },
    attachments: { nodes: attachments.map((url) => ({ url })) },
  });
  const tabs = build(
    { viewer: { login: "me" }, mine: { nodes: [open] } },
    [
      issue("A", "unstarted", 1),
      issue("B", "started", 3, [open.url]),
      issue("C", "started", 2),
      issue("D", "triage", 0),
    ],
    wed,
  ) as Tabs;
  expect(tabs.work.linear.map((c) => c.id)).toEqual(["C", "B", "A", "D"]);
  const b = at(tabs.work.linear, 1);
  expect(b.branch).toBe("feat/x");
  expect(b.who).toBe("PR #9");
  expect(task(b)).toMatch(/^Work on B: B\./);
});

test("clones map to their origin, the one named like the repo first", () => {
  const clones = parseClones(
    "/h/dev/agents-x\tgit@github.com:o/agents.git\n/h/dev/agents\tgit@github.com:o/agents.git\n/h/p/r\thttps://github.com/O/r\n",
  ) as Record<string, string[]>;
  expect(clones["o/agents"]).toEqual(["/h/dev/agents", "/h/dev/agents-x"]);
  expect(clones["O/r"]).toEqual(["/h/p/r"]);
});

describe("feeds while the window is hidden", () => {
  const intervals = { gh: 120000, linear: 300000, clones: 600000 };
  const start = (shown: { v: boolean }) => {
    const ran: string[] = [];
    startFeeds({
      every: (ms: number, fn: (cx?: unknown) => void) => setInterval(fn, ms),
      visible: () => shown.v,
      intervals,
      refresh: (kind: string) => ran.push(kind),
    });
    return ran;
  };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("no feed works while hidden, and each refreshes once on return", () => {
    const shown = { v: false };
    const ran = start(shown);
    vi.advanceTimersByTime(30 * 60000);
    expect(ran).toEqual([]);
    shown.v = true;
    vi.advanceTimersByTime(POLL);
    expect(ran.slice().sort()).toEqual(["clones", "gh", "linear"]);
  });

  test("a feed whose refresh was not skipped is not refreshed again on return", () => {
    const shown = { v: true };
    const ran = start(shown);
    expect(ran.slice().sort()).toEqual(["clones", "gh", "linear"]);
    ran.length = 0;
    vi.advanceTimersByTime(POLL * 3);
    expect(ran).toEqual([]);
    shown.v = false;
    vi.advanceTimersByTime(60000);
    shown.v = true;
    vi.advanceTimersByTime(POLL);
    expect(ran).toEqual([]);
  });

  test("only the feeds that came due while hidden are made up", () => {
    const shown = { v: true };
    const ran = start(shown);
    ran.length = 0;
    vi.advanceTimersByTime(110000);
    shown.v = false;
    vi.advanceTimersByTime(20000); // gh (2 min) comes due hidden
    shown.v = true;
    vi.advanceTimersByTime(POLL);
    expect(ran).toEqual(["gh"]);
  });
});

describe("agentCalls", () => {
  const base = { folder: "/w/r", name: "Claude", argv: ["claude"], task: "go" };
  const args = { folder: "/w/r", name: "Claude", argv: ["claude"], task: "go" };

  test("focused, in an open space: select it, then a tab in it", () => {
    expect(agentCalls({ ...base, at: "s1", focus: true })).toEqual([
      ["space.select", { id: "s1" }],
      ["tab.new", { space: "s1", ...args }],
    ]);
  });

  test("focused, no space yet: a new space", () => {
    expect(agentCalls({ ...base, at: undefined, focus: true })).toEqual([
      ["space.new", { folder: "/w/r", argv: ["claude"], task: "go" }],
    ]);
  });

  test("in the background, in an open space: no select, an unfocused tab", () => {
    expect(agentCalls({ ...base, at: "s1", focus: false })).toEqual([
      ["tab.new", { space: "s1", ...args, focus: false }],
    ]);
  });

  test("in the background, no space yet: an unfocused new space", () => {
    expect(agentCalls({ ...base, at: undefined, focus: false })).toEqual([
      ["space.new", { folder: "/w/r", argv: ["claude"], task: "go", focus: false }],
    ]);
  });
});
