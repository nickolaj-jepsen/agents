import { readChildren } from "@agents/herdr/children.ts";
import { describe, expect, it } from "vitest";
import { createBridge } from "./bridge.ts";
import { claudeChildren, createSince, piChildren } from "./children.ts";
import { createLabeler } from "./labeler.ts";

describe("Claude Code's agents", () => {
  it("map to the label's states, oldest first, named by what they were given", () => {
    const children = claudeChildren([
      { id: "b", status: "completed", description: "Second", startTime: 2, type: "Explore" },
      { id: "a", status: "running", description: "First", label: "First", startTime: 1 },
      { id: "c", status: "killed", name: "named", startTime: 3, label: "Reading x.ts\nmore" },
      { id: "d", status: "pending", type: "Plan", startTime: 4 },
      { id: "e", status: "unknown-status", startTime: 5 },
    ]);
    expect(children.map((c) => [c.id, c.name, c.state, c.doing])).toEqual([
      ["a", "First", "working", ""],
      ["b", "Second", "idle", ""],
      ["c", "named", "interrupted", "Reading x.ts"],
      ["d", "Plan", "working", ""],
    ]);
  });
});

describe("pi's agents", () => {
  it("leave out closed children, and a stopped publisher has none", () => {
    const snapshot = {
      protocol: 1 as const,
      sessionId: "s",
      instanceId: "i",
      sequence: 1,
      type: "snapshot" as const,
      agents: [
        { id: "a", name: "open", state: "working" as const, closed: false },
        { id: "b", name: "closed", state: "idle" as const, closed: true },
      ],
    };
    expect(piChildren(snapshot, () => ({ model: "m" }))).toEqual([
      { id: "a", name: "open", state: "working", model: "m" },
    ]);
    expect(piChildren({ ...snapshot, type: "stopped" }, () => ({}))).toEqual([]);
    expect(piChildren(undefined, () => ({}))).toEqual([]);
  });
});

describe("the state clock", () => {
  it("keeps a child's time while its state holds, and starts it again on a change", () => {
    let now = 100;
    const since = createSince(() => now);
    expect(since([{ id: "a", state: "working" }])[0]!.since).toBe(100);
    now = 200;
    expect(since([{ id: "a", state: "working" }])[0]!.since).toBe(100);
    expect(since([{ id: "a", state: "idle" }])[0]!.since).toBe(200);
    since([]);
    now = 300;
    expect(since([{ id: "a", state: "idle" }])[0]!.since).toBe(300);
  });
});

describe("the bridge", () => {
  const setup = (fail = () => false) => {
    const calls: string[][] = [];
    const labeler = createLabeler({
      terminal: "t1",
      run: async (args) => {
        calls.push(args);
        if (fail()) throw new Error("core down");
      },
    });
    return { calls, bridge: createBridge({ app: "claude-code", labeler, now: () => 5 }) };
  };

  it("writes a label only when its value changes", async () => {
    const { calls, bridge } = setup();
    const kids = [{ id: "a", state: "working" as const }];
    await bridge.children(kids);
    await bridge.children(kids);
    expect(calls).toHaveLength(1);
    const value = calls[0]![2]!.slice("agents.children=".length);
    expect(readChildren(value, "claude-code")?.children[0]?.since).toBe(5);
    expect(bridge.status().children).toBe(1);
  });

  it("tries a failed write again at the next set, and says it failed meanwhile", async () => {
    let down = true;
    const { calls, bridge } = setup(() => down);
    await bridge.session("s1");
    expect(bridge.status().lastError).toBe("core down");
    down = false;
    await bridge.session("s1");
    expect(calls).toHaveLength(2);
    expect(bridge.status().lastError).toBeUndefined();
  });

  it("writes what failed along with the next set of another label", async () => {
    let down = true;
    const { calls, bridge } = setup(() => down);
    await bridge.session("s1");
    down = false;
    await bridge.children([{ id: "a", state: "working" }]);
    expect(calls[1]!.slice(2).map((kv) => kv.split("=")[0])).toEqual([
      "agents.session",
      "agents.children",
    ]);
    expect(bridge.status().lastError).toBeUndefined();
  });

  it("clears every label it writes at the start and at the end", async () => {
    const { calls, bridge } = setup();
    await bridge.start("s1");
    await bridge.end();
    const keys = (call: string[]) => call.slice(2).map((kv) => kv.split("=")[0]);
    expect(keys(calls[0]!)).toEqual([
      "agents.ask",
      "fireproof.pi-ask",
      "agents.children",
      "agents.session",
    ]);
    // Only what is set gets cleared again: the rest is already empty.
    expect(calls[1]!.slice(2)).toEqual(["agents.session="]);
  });
});
