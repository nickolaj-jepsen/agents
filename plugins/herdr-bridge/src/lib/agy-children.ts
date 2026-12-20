/**
 * Pure mapper from Antigravity child conversations (from `ConversationService/ListConversations`)
 * or fallback scratch-tracked subagent calls into Herdr `CHILDREN` label entries.
 */
import type { ChildConversation } from "@agents/agy/conversation.ts";
import type { ChildInput } from "@agents/herdr/children.ts";
import type { AgentState } from "@agents/herdr/labels.ts";

export type TrackedAgyChild = {
  id: string;
  name: string;
  state: AgentState;
  task: string;
  model: string;
  cwd: string;
  since: number;
};

/** Converts `ConversationService` child records into Herdr `ChildInput[]`. */
export function agyChildrenFromConversations(
  conversations: readonly ChildConversation[],
): ChildInput[] {
  return [...conversations]
    .sort((a, b) => (a.updateTime < b.updateTime ? -1 : a.updateTime > b.updateTime ? 1 : 0))
    .map((c) => {
      const parsed = c.updateTime ? Date.parse(c.updateTime) : NaN;
      return {
        id: c.id,
        name: c.title || c.summary || c.id,
        state: c.runState,
        task: c.summary || c.title,
        doing: c.runState === "working" ? c.summary : "",
        model: "",
        cwd: "",
        since: Number.isFinite(parsed) ? parsed : null,
      };
    });
}

/** Updates a fallback tracked child map for a `PreToolUse` / `PostToolUse` subagent call. */
export function trackAgyToolEvent(
  current: readonly TrackedAgyChild[],
  event: {
    phase: "pre" | "post";
    id: string;
    name: string;
    args: Record<string, unknown>;
    cwd: string;
    error?: string;
    now: number;
  },
): TrackedAgyChild[] {
  const list = [...current];
  if (event.name === "manage_subagents") {
    const action = typeof event.args.Action === "string" ? event.args.Action : "";
    if (event.phase === "post" && action === "kill_all") {
      return list.map((c) => (c.state === "working" ? { ...c, state: "interrupted" } : c));
    }
    return list;
  }
  if (event.name === "invoke_subagent") {
    const role = typeof event.args.Role === "string" ? event.args.Role : "";
    const prompt = typeof event.args.Prompt === "string" ? event.args.Prompt : "";
    const model = typeof event.args.Model === "string" ? event.args.Model : "";
    const id = event.id || role || `sub-${event.now}`;
    const idx = list.findIndex((c) => c.id === id);
    if (event.phase === "pre") {
      const entry: TrackedAgyChild = {
        id,
        name: role || "Subagent",
        state: "working",
        task: prompt,
        model,
        cwd: event.cwd,
        since: event.now,
      };
      if (idx >= 0) list[idx] = entry;
      else list.push(entry);
    } else if (idx >= 0 && event.error) {
      list[idx] = { ...list[idx]!, state: "failed" };
    }
    return list;
  }
  if (event.name === "swarm") {
    const action = typeof event.args.action === "string" ? event.args.action : "";
    const name = typeof event.args.name === "string" ? event.args.name : "";
    if (event.phase === "pre" && action === "add" && name) {
      const brief = typeof event.args.brief === "string" ? event.args.brief : "";
      const model = typeof event.args.model === "string" ? event.args.model : "";
      const entry: TrackedAgyChild = {
        id: `swarm:${name}`,
        name,
        state: "working",
        task: brief,
        model,
        cwd: event.cwd,
        since: event.now,
      };
      const idx = list.findIndex((c) => c.id === entry.id);
      if (idx >= 0) list[idx] = entry;
      else list.push(entry);
    } else if (event.phase === "post" && action === "kill" && name) {
      const idx = list.findIndex((c) => c.id === `swarm:${name}`);
      if (idx >= 0) list[idx] = { ...list[idx]!, state: "interrupted" };
    }
    return list;
  }
  return list;
}

/** Converts fallback tracked children into Herdr `ChildInput[]`. */
export function agyChildrenFromTracked(tracked: readonly TrackedAgyChild[]): ChildInput[] {
  return tracked.map((c) => ({
    id: c.id,
    name: c.name,
    state: c.state,
    task: c.task,
    doing: "",
    model: c.model,
    cwd: c.cwd,
    since: c.since,
  }));
}
