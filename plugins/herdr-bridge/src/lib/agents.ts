/**
 * pi-agents' child lifecycle: the snapshots that package publishes on pi's event bus, read here so
 * each child agent gets a row under pi's in Herdr's sidebar. This is the consumer's half of that
 * protocol and imports nothing of pi-agents: a snapshot is checked whole before any of it is used.
 * The states are the ones the children label carries (`@agents/herdr/labels.ts`).
 */
import { isAgentState, type AgentState } from "@agents/herdr/labels.ts";

/** Channels pi-agents publishes its child lifecycle on, independent of its UI. */
export const AGENTS_STATE_EVENT = "pi-agents:state";
export const AGENTS_STATE_REQUEST_EVENT = "pi-agents:state:request";

const PROTOCOL = 1;

export type AgentLifecycleState = AgentState;

/** The lifecycle fields of a snapshot entry; prompts and results stay in pi-agents. */
export type AgentLifecycle = {
  id: string;
  name: string;
  state: AgentLifecycleState;
  closed: boolean;
};

/** One complete replacement snapshot of a session publisher's agents. */
export type AgentsSnapshot = {
  protocol: 1;
  sessionId: string;
  instanceId: string;
  sequence: number;
  type: "snapshot" | "stopped";
  agents: readonly AgentLifecycle[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isAgent = (value: unknown): value is AgentLifecycle =>
  isRecord(value) &&
  typeof value.id === "string" &&
  typeof value.name === "string" &&
  typeof value.closed === "boolean" &&
  isAgentState(value.state);

/** A whole snapshot, or `undefined`: a partial one would misstate a child. */
export const parseSnapshot = (value: unknown): AgentsSnapshot | undefined => {
  if (!isRecord(value) || value.protocol !== PROTOCOL) return undefined;
  if (typeof value.sessionId !== "string" || value.sessionId === "") return undefined;
  if (typeof value.instanceId !== "string" || value.instanceId === "") return undefined;
  if (typeof value.sequence !== "number" || !Number.isInteger(value.sequence)) return undefined;
  if (value.sequence < 1) return undefined;
  if (value.type !== "snapshot" && value.type !== "stopped") return undefined;
  if (!Array.isArray(value.agents) || !value.agents.every(isAgent)) return undefined;
  return value as AgentsSnapshot;
};

export type AgentTracker = {
  /** Takes one event; false for a duplicate, stale, malformed or other-session snapshot. */
  accept(value: unknown): boolean;
};

/**
 * Orders one publisher's snapshots: each one accepted replaces the last, so an older one must not
 * follow it. What a snapshot holds, `stopped` included, is the caller's to apply.
 */
export const createAgentTracker = (
  sessionId: () => string | undefined = () => undefined,
): AgentTracker => {
  let instanceId: string | undefined;
  let sequence = 0;
  return {
    accept(value) {
      const snapshot = parseSnapshot(value);
      if (!snapshot) return false;
      // A snapshot from a replaced session would bring its children back.
      const current = sessionId();
      if (current !== undefined && snapshot.sessionId !== current) return false;
      if (snapshot.instanceId === instanceId) {
        // Duplicates and late snapshots are older news than the one held.
        if (snapshot.sequence <= sequence) return false;
      } else {
        // A new publisher lifetime numbers its snapshots from one again.
        instanceId = snapshot.instanceId;
      }
      sequence = snapshot.sequence;
      return true;
    },
  };
};
