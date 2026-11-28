/**
 * Claude's native status-line input, as this command reads it: one JSON object on stdin, with the
 * fields it needs and nothing invented. The native document is much larger (session ids, the
 * transcript's path, rate limits, the prompt cache, vim mode, a cloud session); every field here is
 * optional as far as this command is concerned, and one of the wrong type is dropped rather than
 * allowed to fail the whole line, because the status line is drawn on a session's own schedule and
 * a thrown error would take it away.
 *
 * `costUsd` and `context.percent` keep missing and zero apart: absent is a host that said nothing,
 * `0` is a reading of nothing spent, and the footer draws only the second.
 */

/** The pull request of the current branch, as Claude's own footer badge reports it. */
export type NativePr = {
  number: number;
  url?: string;
  /** `draft`, `approved`, `pending` or `changes_requested`. */
  reviewState?: string;
};

export type StatusInput = {
  /** The checkout the session is working in: `workspace.current_dir`, else `cwd`. */
  cwd?: string;
  /** `model.id` and its display name, which is what a person reads. */
  model?: { id?: string; name?: string };
  /** `effort.level`: the live reasoning effort, on a model that has one. */
  effort?: string;
  /** `context_window.used_percentage` (null until a reply has landed) and the window's size. */
  context?: { percent: number | null; window?: number };
  /** `cost.total_cost_usd`: what the tokens used would be priced at, not a bill. */
  costUsd?: number;
  /** `fast_mode`: true only when the session is in fast mode. */
  fast?: boolean;
  /** `rate_limits`: the two windows a subscriber's plan reports, and nothing else. */
  limits?: { fiveHour?: RateWindow; sevenDay?: RateWindow };
  pr?: NativePr;
};

/** One rate-limit window: its share used, and the second it resets at when the host says. */
export type RateWindow = { percent: number; resetsAt?: number };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

const finite = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** A reading a host reports as a number, or as null for one it has not made yet. */
const measured = (value: unknown) => (value === null ? null : finite(value));

/** A count of cells or tokens: a whole, non-negative number, or nothing. */
const count = (value: unknown) => {
  const number = finite(value);
  return number !== undefined && number >= 0 ? number : undefined;
};

const at = (object: Record<string, unknown> | undefined, key: string) =>
  object === undefined ? undefined : object[key];

const object = (value: unknown) => (isObject(value) ? value : undefined);

/** A percentage a plan reports: Claude allows above 100 once a limit is exceeded. */
const share = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

/** One window of `rate_limits`, when its own share parses; the reset second is optional. */
const window = (value: unknown): RateWindow | undefined => {
  const data = object(value);
  const percent = share(at(data, "used_percentage"));
  if (percent === undefined) return undefined;
  const resetsAt = finite(at(data, "resets_at"));
  return { percent, ...(resetsAt !== undefined ? { resetsAt } : {}) };
};

/** The plan's windows: only the two this line knows, and only those the host has reported. */
const limits = (value: unknown) => {
  const data = object(value);
  if (data === undefined) return undefined;
  const fiveHour = window(data.five_hour);
  const sevenDay = window(data.seven_day);
  if (fiveHour === undefined && sevenDay === undefined) return undefined;
  return {
    ...(fiveHour ? { fiveHour } : {}),
    ...(sevenDay ? { sevenDay } : {}),
  };
};

/** The session's pull request, when Claude names one; a number and a URL are both needed. */
const pr = (value: unknown): NativePr | undefined => {
  const data = object(value);
  const number = count(at(data, "number"));
  if (number === undefined) return undefined;
  const url = text(at(data, "url"));
  const reviewState = text(at(data, "review_state"));
  return { number, ...(url ? { url } : {}), ...(reviewState ? { reviewState } : {}) };
};

/**
 * The native document as `StatusInput`, or `undefined` when stdin was not a JSON object at all —
 * the one case where the command has nothing to say and draws nothing.
 */
export const parseInput = (raw: string): StatusInput | undefined => {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isObject(data)) return undefined;

  const workspace = object(data.workspace);
  const model = object(data.model);
  const cost = object(data.cost);
  const contextWindow = object(data.context_window);

  const id = text(at(model, "id"));
  const name = text(at(model, "display_name"));
  const percent = measured(at(contextWindow, "used_percentage"));
  const window = count(at(contextWindow, "context_window_size"));
  const effort = text(at(object(data.effort), "level"));
  const cwd = text(at(workspace, "current_dir")) ?? text(data.cwd);
  const costUsd = count(at(cost, "total_cost_usd"));
  const pull = pr(data.pr);
  const plan = limits(data.rate_limits);

  return {
    ...(cwd ? { cwd } : {}),
    ...(id || name ? { model: { ...(id ? { id } : {}), ...(name ? { name } : {}) } } : {}),
    ...(effort ? { effort } : {}),
    ...(percent !== undefined || window !== undefined
      ? { context: { percent: percent ?? null, ...(window !== undefined ? { window } : {}) } }
      : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(data.fast_mode === true ? { fast: true } : {}),
    ...(plan ? { limits: plan } : {}),
    ...(pull ? { pr: pull } : {}),
  };
};
