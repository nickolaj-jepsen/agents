/**
 * The labels an agent's bridge (`plugins/herdr-bridge`, in pi and in Claude Code) sets on its own
 * Herdr terminal, and Herdr's UI (`apps/herdr-ui`) reads. A label is the only channel between the
 * two: the bridge runs `hc label <terminal> <key>=<value>`, and a mod reads `terminal.labels[key]`.
 * Any program can label its own terminal, so a reader treats every value as untrusted text, and
 * takes a value only from a terminal whose reported app is the one the value names.
 */

/** The pending question, as JSON (`ask.ts`); empty when there is none. */
export const ASK = "agents.ask";
/**
 * Where a pi bridge from before `ASK` wrote the question (it was born in the owner's NixOS
 * configuration, `fireproof`). Read as well as `ASK`, and cleared with it, until no such pi runs.
 */
export const LEGACY_ASK = "fireproof.pi-ask";

/** The agent's subagents, as JSON (`children.ts`); empty when it has none. */
export const CHILDREN = "agents.children";

/** Which harness session runs in the terminal, as JSON (`session.ts`); empty once it has ended. */
export const SESSION = "agents.session";

/** The OSC 7501 app name reported by Antigravity CLI (`agy`). */
export const ANTIGRAVITY_APP = "antigravity";

/** The states a subagent can be in, as `CHILDREN` holds them. */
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
