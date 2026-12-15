/**
 * Each harness's subagents as the rows of the `CHILDREN` label (`@agents/herdr/children.ts`): pi's
 * from `pi-agents`' snapshots and the context its `agent_spawn` calls gave, Claude Code's from
 * `$.agent.list()`. Herdr draws them under the agent's own row.
 */
import type { ChildInput } from "@agents/herdr/children.ts";
import type { AgentState } from "@agents/herdr/labels.ts";
import type { AgentsSnapshot } from "./agents.ts";

export type AgentContext = { task?: string; model?: string; cwd?: string };

/**
 * When each child entered the state it is in, as this bridge first saw it there. A child keeps its
 * time while its state holds, and the times of children no longer listed are forgotten.
 */
export function createSince(now: () => number = Date.now) {
  const seen = new Map<string, { state: string; at: number }>();
  return <C extends { id: string; state: string }>(
    children: readonly C[],
  ): (C & { since: number })[] => {
    const ids = new Set(children.map((c) => c.id));
    for (const id of seen.keys()) if (!ids.has(id)) seen.delete(id);
    return children.map((c) => {
      const held = seen.get(c.id);
      if (held?.state === c.state) return { ...c, since: held.at };
      const at = now();
      seen.set(c.id, { state: c.state, at });
      return { ...c, since: at };
    });
  };
}

/** pi's open children, in the snapshot's order, with what their spawn calls said about them. */
export function piChildren(
  snapshot: AgentsSnapshot | undefined,
  context: (id: string, name: string) => AgentContext,
): ChildInput[] {
  if (!snapshot || snapshot.type === "stopped") return [];
  return snapshot.agents
    .filter((a) => !a.closed)
    .map((a) => ({ id: a.id, name: a.name, state: a.state, ...context(a.id, a.name) }));
}

/** The fields of Claude Code's `AgentInfo` this reads; the rest is left alone. */
export type ClaudeAgent = {
  id: string;
  name?: string;
  description?: string;
  type?: string;
  status: string;
  label?: string;
  startTime?: number;
  cwd?: string;
  model?: string;
};

/** Claude Code's agent statuses, as the label's states. */
const CLAUDE_STATES: Readonly<Record<string, AgentState>> = {
  pending: "working",
  running: "working",
  waiting: "waiting",
  idle: "idle",
  completed: "idle",
  failed: "failed",
  killed: "interrupted",
};

/**
 * Claude Code's subagents and teammates, oldest first. `label` is the agent's latest progress
 * summary, or its description when it has none: only a summary that differs is what it is doing.
 */
export function claudeChildren(agents: readonly ClaudeAgent[]): ChildInput[] {
  return [...agents]
    .filter((a) => typeof a.id === "string" && a.id && Object.hasOwn(CLAUDE_STATES, a.status))
    .sort((a, b) => (a.startTime ?? 0) - (b.startTime ?? 0))
    .map((a) => {
      const task = a.description ?? "";
      const label = a.label ?? "";
      return {
        id: a.id,
        name: a.name || task || a.type || a.id,
        state: CLAUDE_STATES[a.status] as AgentState,
        task,
        doing: label && label !== task ? (label.split("\n").find((l) => l.trim()) ?? "") : "",
        model: a.model ?? "",
        cwd: a.cwd ?? "",
      };
    });
}
