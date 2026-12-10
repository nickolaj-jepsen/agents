import assert from "node:assert/strict";
import { test } from "vitest";
import { createAgentTracker, parseSnapshot } from "./agents.ts";
import type { AgentLifecycle, AgentsSnapshot } from "./agents.ts";

type LifecycleState = AgentLifecycle["state"];

const agent = (id: string, state: LifecycleState, closed = false): AgentLifecycle => ({
  id,
  name: id,
  state,
  closed,
});

type SnapshotOptions = {
  type?: AgentsSnapshot["type"];
  sessionId?: string;
  instanceId?: string;
  sequence?: number;
  agents?: readonly AgentLifecycle[];
};

const snapshot = ({
  type = "snapshot",
  sessionId = "session-1",
  instanceId = "instance-1",
  sequence = 1,
  agents = [],
}: SnapshotOptions = {}): AgentsSnapshot => ({
  protocol: 1,
  sessionId,
  instanceId,
  sequence,
  type,
  agents,
});

test("malformed snapshots are ignored whole, including legacy queued states", () => {
  const tracker = createAgentTracker();
  tracker.accept(snapshot({ agents: [agent("a", "working")] }));
  const cases: unknown[] = [
    null,
    "snapshot",
    { ...snapshot(), protocol: 2 },
    { ...snapshot({ sequence: 2 }), agents: "not an array" },
    snapshot({
      sequence: 2,
      agents: [{ id: "a", name: "a", state: "queued", closed: false }] as never,
    }),
    snapshot({ sequence: 2, agents: [{ id: "a", name: "a", state: "idle" }] as never }),
    snapshot({ sequence: 0 }),
    snapshot({ sequence: 1.5 }),
    { ...snapshot({ sequence: 2 }), sequence: "2" },
    snapshot({ sequence: 2, instanceId: "" }),
    snapshot({ sequence: 2, sessionId: "" }),
    { ...snapshot({ sequence: 2 }), type: "replaced" },
  ];
  for (const value of cases) assert.equal(tracker.accept(value), false);
  assert.equal(parseSnapshot(cases[4]), undefined);
  // None of them moved the sequence on.
  assert.equal(tracker.accept(snapshot({ sequence: 2 })), true);
});

test("duplicates and stale sequences are ignored", () => {
  const tracker = createAgentTracker();
  assert.equal(tracker.accept(snapshot({ sequence: 1, agents: [agent("a", "working")] })), true);
  assert.equal(tracker.accept(snapshot({ sequence: 3, agents: [agent("a", "idle")] })), true);
  assert.equal(tracker.accept(snapshot({ sequence: 2, agents: [agent("a", "working")] })), false);
  assert.equal(tracker.accept(snapshot({ sequence: 3, agents: [agent("a", "waiting")] })), false);
  assert.equal(tracker.accept(snapshot({ sequence: 4, agents: [agent("a", "waiting")] })), true);
});

test("a new publisher instance starts its own sequence again", () => {
  const tracker = createAgentTracker();
  tracker.accept(snapshot({ instanceId: "first", sequence: 7, agents: [agent("a", "working")] }));
  assert.equal(
    tracker.accept(
      snapshot({ instanceId: "second", sequence: 1, agents: [agent("b", "waiting")] }),
    ),
    true,
  );
});

test("a replaced session's snapshots are ignored", () => {
  let current = "session-1";
  const tracker = createAgentTracker(() => current);
  assert.equal(
    tracker.accept(
      snapshot({ sessionId: "session-1", sequence: 1, agents: [agent("a", "working")] }),
    ),
    true,
  );
  current = "session-2";
  assert.equal(
    tracker.accept(
      snapshot({
        sessionId: "session-1",
        instanceId: "old",
        sequence: 2,
        agents: [agent("b", "waiting")],
      }),
    ),
    false,
  );
  assert.equal(
    tracker.accept(
      snapshot({
        sessionId: "session-2",
        instanceId: "new",
        sequence: 1,
        agents: [agent("c", "waiting")],
      }),
    ),
    true,
  );
});

test("a late snapshot cannot follow the stopped one of its instance", () => {
  const tracker = createAgentTracker();
  tracker.accept(snapshot({ sequence: 1, agents: [agent("a", "working")] }));
  assert.equal(tracker.accept(snapshot({ sequence: 2, type: "stopped" })), true);
  assert.equal(tracker.accept(snapshot({ sequence: 2, agents: [agent("a", "working")] })), false);
  assert.equal(tracker.accept(snapshot({ sequence: 3, agents: [agent("c", "working")] })), true);
});
