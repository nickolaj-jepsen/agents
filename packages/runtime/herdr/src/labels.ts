/**
 * The labels pi's bridge (`plugins/herdr-bridge`) sets on Herdr terminals and Herdr's UI
 * (`apps/herdr-ui`) reads. A label is the only channel between the two: the bridge runs
 * `hc label <terminal> <key>=<value>`, and a mod reads `terminal.labels[key]`. Any program can
 * label its own terminal, so a reader treats every value as untrusted text.
 *
 * The keys keep the `fireproof.` prefix they had when the bridge lived in the NixOS configuration:
 * a terminal labelled by an older bridge is still read.
 */

/** pi's pending question, as JSON (`ask.ts`); empty when there is none. */
export const ASK = "fireproof.pi-ask";

/** `"true"` on the read-only terminal that follows one of pi's child agents. */
export const MONITOR = "fireproof.pi-agent-monitor";
/** The bridge instance that started a monitor: only its owner may end it. */
export const OWNER = "fireproof.pi-owner";
/** The pi session a monitor belongs to. */
export const SESSION = "fireproof.pi-session";
/** The child agent's id, name and lifecycle state (`AGENT_STATES`). */
export const AGENT_ID = "fireproof.pi-agent-id";
export const AGENT_NAME = "fireproof.pi-agent-name";
export const AGENT_STATE = "fireproof.pi-agent-state";

/** The states a child agent can be in, as `AGENT_STATE` holds them. */
export const AGENT_STATES = [
  "working",
  "waiting",
  "idle",
  "failed",
  "interrupted",
  "skipped",
] as const;

export type AgentState = (typeof AGENT_STATES)[number];

/** Whether a string is one of the states. Not `in`: `"constructor"` is no state. */
export const isAgentState = (value: unknown): value is AgentState =>
  typeof value === "string" && (AGENT_STATES as readonly string[]).includes(value);

/** The longest agent name a label carries. */
export const AGENT_NAME_MAX = 160;

/** `key=value`, as `hc label` and `hc run --label` take it. */
export const labelArg = (key: string, value: string): string => `${key}=${value}`;
