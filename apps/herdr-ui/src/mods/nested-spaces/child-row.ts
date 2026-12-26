// An agent's subagents, as its bridge (pi's or Claude Code's) lists them in the children label on the
// agent's own terminal (`@agents/herdr/children.ts`): what the sidebar draws under the agent's row
// when its chip is open. Nothing here is a terminal of its own.
import { readChildren, type Child, type Children } from "@agents/herdr/children.ts";
import { AGENT_NAME_MAX, CHILDREN } from "@agents/herdr/labels.ts";
import { appOf, type TerminalLike } from "../../shared/answer.ts";

export const clean = (value: unknown): string =>
  typeof value === "string"
    ? value
        .replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b[\]P^_][\s\S]*?(?:\x07|\x1b\\)/g, " ")
        .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, " ")
        .trim()
        .slice(0, AGENT_NAME_MAX)
    : "";

// A child waiting on its parent is not waiting on the person: only a failure is drawn as needing
// attention, and a finished child is "done" rather than "idle".
const STATES = new Map<string, { label: string; tone: string }>([
  ["working", { label: "Working", tone: "working" }],
  ["waiting", { label: "Waiting", tone: "idle" }],
  ["idle", { label: "Finished", tone: "done" }],
  ["failed", { label: "Failed", tone: "blocked" }],
  ["interrupted", { label: "Interrupted", tone: "idle" }],
  ["skipped", { label: "Skipped", tone: "idle" }],
]);

/** The children an agent's terminal lists (`{ children, more }`), or none: only an agent's own
 *  label, written by the app it reports, is read. */
export function childrenOf(t: TerminalLike | null | undefined): Children {
  return readChildren(t?.labels?.[CHILDREN], appOf(t)) ?? { children: [], more: 0 };
}

export interface ChildRowView {
  label: string;
  tone: string;
  line: string;
  tooltip: string;
}

/** How a child's row reads: its state's word and tone, the line under its name, and its tooltip. */
export function childRow(c: Partial<Child> & { state: string }): ChildRowView {
  const state = STATES.get(c.state) ?? { label: "Unknown", tone: "idle" };
  const name = c.name ?? "";
  const line = c.doing || c.task || "";
  const tooltip = [
    `${name} · ${state.label}`,
    c.task && c.task !== name ? c.task : "",
    c.doing ? `Now: ${c.doing}` : "",
    [c.model, c.cwd].filter(Boolean).join(" · "),
  ]
    .filter(Boolean)
    .join("\n");
  return { ...state, line: line === name ? "" : line, tooltip };
}

/** The chip on an agent's row: how many children work, how many failed, and the whole count, with
 *  the `more` its label had no room for. */
export function childCounts(
  children: readonly { state: string }[],
  more = 0,
): { total: number; working: number; failed: number } {
  return {
    total: children.length + more,
    working: children.filter((c) => c.state === "working").length,
    failed: children.filter((c) => c.state === "failed").length,
  };
}
