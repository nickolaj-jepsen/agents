import type { AgentInfo, PaneInfo, SpaceInfo } from "herdr";
import { describe, expect, test } from "vitest";
import { reorderIds } from "../mods/nested-spaces/sidebar-logic.ts";
import {
  buildSidebarModel,
  computeRecentRepos,
  place,
  rebuiltMachine,
  where,
} from "../mods/nested-spaces/model.pure.ts";
import type { GitFacts, SidebarTerminal } from "../mods/nested-spaces/types.ts";

const makeSpace = (over: Partial<SpaceInfo> & { id: string }): SpaceInfo =>
  ({
    name: over.id,
    named: false,
    folder: `/home/u/dev/${over.id}`,
    machine: null,
    active: false,
    tabs: [{ id: `tab-${over.id}`, name: "t", named: false, active: true, settled: false }],
    ...over,
  }) as SpaceInfo;

const prog = (name: string, agent: boolean) => ({
  key: name.toLowerCase(),
  name,
  tile: null,
  color: null,
  shell: !agent,
  agent,
  icon: null,
  tint: false,
});

const makePane = (over: Partial<PaneInfo>): PaneInfo =>
  ({
    pane: "p1",
    tab: "tab-s1",
    name: "",
    terminal: "t1",
    title: "bash",
    cwd: "/home/u/dev/agents",
    branch: null,
    app: null,
    status: "idle",
    focused: false,
    zoomed: false,
    attention: null,
    program: prog("bash", false),
    program_background: null,
    ...over,
  }) as PaneInfo;

const makeAgent = (over: Partial<AgentInfo>): AgentInfo =>
  ({
    address: "t1",
    space: "s1",
    space_name: "agents",
    tab: "tab-s1",
    tab_index: 0,
    tab_name: "t",
    pane: "p1",
    pane_name: "",
    app: "pi",
    title: "pi",
    status: "working",
    since: 5000,
    focused: false,
    active: true,
    cwd: "/home/u/dev/agents",
    program: prog("pi", true),
    ...over,
  }) as AgentInfo;

const makeGit = (top: string, repo: string, over: Partial<GitFacts> = {}): GitFacts => ({
  top,
  name: repo.split("/").slice(-2, -1)[0] ?? "repo",
  lines: { added: 0, removed: 0 },
  dirty: false,
  branch: "main",
  ahead: 0,
  behind: 0,
  repo: JSON.stringify([null, repo]),
  linked: repo !== `${top}/.git`,
  ...over,
});

describe("nested-spaces pure model", () => {
  test("groups worktrees under one repo with main checkout first and folded repos last", () => {
    const main = makeSpace({ id: "s1", folder: "/home/u/dev/agents" });
    const wt = makeSpace({ id: "s2", folder: "/home/u/wt/feat" });
    const empty = makeSpace({ id: "s3", folder: "/home/u/dev/idle" });
    const git: Record<string, GitFacts | null> = {
      [where(main, [])]: makeGit("/home/u/dev/agents", "/home/u/dev/agents/.git"),
      [where(wt, [])]: makeGit("/home/u/wt/feat", "/home/u/dev/agents/.git", {
        branch: "feat",
        linked: true,
      }),
      [where(empty, [])]: makeGit("/home/u/dev/idle", "/home/u/dev/idle/.git"),
    };
    const m = buildSidebarModel({
      now: 10_000,
      spaces: [empty, wt, main],
      panes: [
        makePane({
          pane: "p1",
          tab: "tab-s1",
          terminal: "t1",
          title: "pi",
          cwd: "/home/u/dev/agents",
          status: "working",
          program: prog("pi", true),
        }),
        makePane({
          pane: "p2",
          tab: "tab-s2",
          terminal: "t2",
          title: "claude",
          cwd: "/home/u/wt/feat",
          status: "blocked",
          program: prog("Claude Code", true),
        }),
        makePane({
          pane: "p3",
          tab: "tab-s3",
          terminal: "t3",
          title: "bash",
          cwd: "/home/u/dev/idle",
          status: "idle",
          program: prog("bash", false),
        }),
      ],
      agents: [
        makeAgent({
          address: "t1",
          space: "s1",
          tab: "tab-s1",
          pane: "p1",
          status: "working",
          since: 5000,
        }),
        makeAgent({
          address: "t2",
          space: "s2",
          tab: "tab-s2",
          pane: "p2",
          app: "claude-code",
          title: "claude",
          status: "blocked",
          since: 2000,
          program: prog("Claude Code", true),
        }),
      ],
      terminals: [
        { address: "t1", state: "live" },
        { address: "t2", state: "live" },
      ] as SidebarTerminal[],
      git,
      seen: { s1: 0, s2: 0, s3: 0 },
      expired: new Set(),
      since: {},
      foldedRepos: new Set([JSON.stringify([null, "/home/u/dev/idle/.git"])]),
      openedRepos: new Set(),
      repoOrder: [],
      checkoutOrder: {},
      agentOrder: [],
    });

    expect(m.repos.map((r) => [r.name, r.folded])).toEqual([
      ["agents", false],
      ["idle", true],
    ]);
    expect(m.repos[0]?.checkouts.map((c) => c.git?.branch)).toEqual(["main", "feat"]);
    expect(m.needs.map((n) => [n.a.address, n.s])).toEqual([["t2", "blocked"]]);
  });

  test("computeRecentRepos stamps newly opened and newly closed repos", () => {
    const repo = {
      id: '["null","/r/.git"]',
      name: "r",
      machine: null,
      target: "s1",
      checkouts: [
        {
          key: "k",
          top: "/r",
          git: makeGit("/r", "/r/.git"),
          space: "s1",
          spaces: ["s1"],
          rows: [],
          shells: [],
          settled: [],
        },
      ],
      counts: {},
      agents: 0,
      shells: 0,
      folded: false,
    };
    const hosts = new Map([[null, [repo]]]);
    const first = computeRecentRepos({
      hosts,
      previousKey: "",
      existing: [],
      hasSpaces: true,
      now: 1000,
    });
    expect(first?.next).toEqual([{ machine: null, folder: "/r", at: 1000, open: true }]);
    const same = computeRecentRepos({
      hosts,
      previousKey: first!.key,
      existing: first!.next,
      hasSpaces: true,
      now: 2000,
    });
    expect(same).toBeNull();
  });

  test("place prefers the first terminal pane cwd and falls back to space folder", () => {
    const s = makeSpace({ id: "s1", folder: "/fallback" });
    expect(place(s, [])).toBe("/fallback");
    expect(place(s, [makePane({ tab: "tab-s1", cwd: "/live" })])).toBe("/live");
  });

  test("rebuiltMachine detects replaced herdr-core errors only", () => {
    expect(
      rebuiltMachine({
        name: "dev",
        state: "unreachable",
        why: 'a different core answers there ("abc123")',
      }),
    ).toBe(true);
    expect(rebuiltMachine({ name: "dev", state: "connected", why: "" })).toBe(false);
  });

  test("reorderIds moves an item forward or backward cleanly", () => {
    expect(reorderIds(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(reorderIds(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
  });
});
