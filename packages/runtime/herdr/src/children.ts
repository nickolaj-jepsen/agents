/**
 * An agent's subagents as the value of the `CHILDREN` label on its own terminal: what the bridge
 * writes (`childrenValue`) and what Herdr's sidebar reads back (`readChildren`) to draw a row for
 * each under the agent's own. pi's children (`pi-agents`) and Claude Code's (`$.agent.list()`) are
 * mapped to the same fields by their bridge.
 *
 * One label for the whole list, replaced on every change: no terminal or process per child, nothing
 * to end when a child goes, and a reader holds no state. The value names the app that wrote it, and
 * a reader takes it only from a terminal that reports that app, so a label an agent left behind when
 * it died is not read under the next program in that terminal.
 */
import { AGENT_NAME_MAX, isAgentState, type AgentState } from "./labels.ts";
import { bounded, isRecord, parseValue, plainText } from "./text.ts";

export const CHILDREN_VERSION = 1;

/** The most children a value holds: the first ones given, which the writer orders. */
export const MAX_CHILDREN = 24;

/** The longest string of each kind: the writer cuts to these, and a longer one was not written by it. */
export const CHILD_CAPS = {
  app: 40,
  id: 200,
  name: AGENT_NAME_MAX,
  task: 600,
  doing: 300,
  model: 120,
  cwd: 600,
};

/** More than the writer produces (24 children at their caps are about 50000 characters). */
export const MAX_CHILDREN_VALUE = 60000;

export type Child = {
  /** The child's own id in its harness. */
  id: string;
  /** What it is called; its id when it has no name. */
  name: string;
  state: AgentState;
  /** What it was asked to do, cut; may be empty. */
  task: string;
  /** What it says it is doing now (a progress summary), cut; may be empty. */
  doing: string;
  model: string;
  cwd: string;
  /** When it started, or its state last changed, in ms since the epoch; null when not known. */
  since: number | null;
};

export type ChildInput = Partial<Omit<Child, "state">> & { id: string; state: AgentState };

/**
 * The label value for these children, or `""` (which clears the label) when there are none.
 * Children past `MAX_CHILDREN` are left out, and `more` says how many.
 */
export function childrenValue(app: string, children: readonly ChildInput[]): string {
  const kept = children.filter((c) => typeof c.id === "string" && c.id && isAgentState(c.state));
  if (!kept.length) return "";
  const list: Child[] = kept.slice(0, MAX_CHILDREN).map((c) => ({
    id: plainText(c.id, CHILD_CAPS.id),
    name: plainText(c.name, CHILD_CAPS.name) || plainText(c.id, CHILD_CAPS.name),
    state: c.state,
    task: plainText(c.task, CHILD_CAPS.task),
    doing: plainText(c.doing, CHILD_CAPS.doing),
    model: plainText(c.model, CHILD_CAPS.model),
    cwd: plainText(c.cwd, CHILD_CAPS.cwd),
    since: typeof c.since === "number" && Number.isFinite(c.since) ? Math.round(c.since) : null,
  }));
  return JSON.stringify({
    v: CHILDREN_VERSION,
    app: plainText(app, CHILD_CAPS.app),
    children: list,
    more: kept.length - list.length,
  });
}

export type Children = { children: Child[]; more: number };

export function readChildren(value: unknown, app: unknown): Children | null {
  const raw = parseValue(value, MAX_CHILDREN_VALUE);
  if (!isRecord(raw) || raw.v !== CHILDREN_VERSION) return null;
  if (typeof app !== "string" || !app || raw.app !== app) return null;
  if (!Array.isArray(raw.children) || raw.children.length > MAX_CHILDREN) return null;
  const more = Number.isInteger(raw.more) && (raw.more as number) >= 0 ? (raw.more as number) : 0;
  const children: Child[] = [];
  for (const c of raw.children) {
    if (!isRecord(c) || !isAgentState(c.state)) return null;
    const id = bounded(c.id, CHILD_CAPS.id);
    const name = bounded(c.name, CHILD_CAPS.name);
    const task = bounded(c.task, CHILD_CAPS.task);
    const doing = bounded(c.doing, CHILD_CAPS.doing);
    const model = bounded(c.model, CHILD_CAPS.model);
    const cwd = bounded(c.cwd, CHILD_CAPS.cwd);
    if (!id?.trim() || name === null || task === null || doing === null) return null;
    if (model === null || cwd === null) return null;
    const since = typeof c.since === "number" && Number.isFinite(c.since) ? c.since : null;
    children.push({ id, name: name.trim() || id, state: c.state, task, doing, model, cwd, since });
  }
  return { children, more };
}
