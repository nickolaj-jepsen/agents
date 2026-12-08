/**
 * The words a machine adds to a session's line, and nothing else: the profile badge a session's
 * account is known by, fast mode, and a plan's rate-limit windows with the fill at which one is
 * worth warning about. They are figures a host reports that mean something only to a person with
 * more than one account or a limit to watch, so the row draws none of them unless a configuration
 * asks for it — the neutral document is the row everyone gets.
 *
 * One document serves both hosts, read from the file the machine names, because the choice belongs
 * to the machine and not to the row: `apps/claude-footer` (Claude's native status line, whose input
 * reports `fast_mode` and `rate_limits`) and `plugins/footer` (Claude's prompt hint row, whose mods API
 * reports the account and the windows and no fast-mode reading at all). A host that has no reading
 * for a word leaves it out however the document reads; nothing is invented to fill the gap, which is
 * why the mod draws the badge and the windows and never `fast`.
 *
 * ```json
 * { "profile": "work", "fast": true, "limits": { "warn": 70 } }
 * ```
 */
import { sanitizeLabel } from "./format.ts";
import type { Part } from "./line.ts";

export type PlanConfig = {
  /** The badge a session's account is known by, drawn first; nothing when undefined. */
  profile: string | undefined;
  /** Whether fast mode is named after the effort, where the host reports that it is in it. */
  fast: boolean;
  /** The fill at which a rate-limit window is worth a warning, when windows are drawn at all. */
  limits: { warn: number } | undefined;
};

/** A limit is worth a word from this much of the window used, unless a machine says otherwise. */
export const DEFAULT_LIMIT_WARN = 70;

/** The line everyone gets: none of the three words. */
export const NEUTRAL_PLAN: PlanConfig = { profile: undefined, fast: false, limits: undefined };

/** One thing that did not parse, and what the neutral value stands in for. */
export type PlanProblem = { where: string; problem: string };

export type PlanResult = { config: PlanConfig; problems: PlanProblem[] };

/** One rate-limit window: its share used, and the second it resets at when the host says. */
export type RateWindow = { percent: number; resetsAt?: number };

/**
 * What a host measured of the plan, absent where it measured nothing: a session off a subscription
 * reports no windows, and a host that cannot say whether it is in fast mode reports no `fast`.
 */
export type PlanReadings = {
  /** True only when the host says the session is in fast mode. */
  fast?: boolean;
  /** The two windows a subscriber's plan reports, and no other kind. */
  limits?: { fiveHour?: RateWindow; sevenDay?: RateWindow };
};

/** What the row draws of the document: the badge where a provider would lead, and the alarms. */
export type PlanParts = {
  profile: Part | undefined;
  /** Fast mode, named plain after the effort. */
  statuses: Part[];
  /** The windows worth a warning, beside the cost. */
  alarms: Part[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A percentage, as a host reports one. */
const percent = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
    ? value
    : undefined;

/** What the row makes of a parsed configuration document, and what it had to refuse. */
export const parsePlanConfig = (value: unknown): PlanResult => {
  const config: PlanConfig = { ...NEUTRAL_PLAN };
  const problems: PlanProblem[] = [];
  if (value === undefined) return { config, problems };
  if (!isRecord(value)) return { config, problems: [{ where: "", problem: "expected an object" }] };

  for (const key of Object.keys(value))
    if (!["profile", "fast", "limits"].includes(key))
      problems.push({ where: key, problem: "unknown setting, ignored" });

  if (value.profile !== undefined) {
    if (typeof value.profile !== "string" || value.profile.trim() === "")
      problems.push({ where: "profile", problem: "expected a word" });
    else config.profile = value.profile.trim();
  }

  if (value.fast !== undefined) {
    if (typeof value.fast !== "boolean")
      problems.push({ where: "fast", problem: "expected true or false" });
    else config.fast = value.fast;
  }

  if (value.limits !== undefined) {
    if (!isRecord(value.limits)) problems.push({ where: "limits", problem: "expected an object" });
    else {
      const warn =
        value.limits.warn === undefined ? DEFAULT_LIMIT_WARN : percent(value.limits.warn);
      if (warn === undefined)
        problems.push({ where: "limits.warn", problem: "expected a number from 0 to 100" });
      else config.limits = { warn };
      for (const key of Object.keys(value.limits))
        if (key !== "warn")
          problems.push({ where: `limits.${key}`, problem: "unknown setting, ignored" });
    }
  }

  return { config, problems };
};

/** The configuration file's text, parsed and validated; absent text is the neutral document. */
export const readPlanConfig = (text: string | undefined): PlanResult => {
  if (text === undefined) return { config: NEUTRAL_PLAN, problems: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      config: NEUTRAL_PLAN,
      problems: [{ where: "", problem: `not JSON: ${(error as Error).message}` }],
    };
  }
  return parsePlanConfig(parsed);
};

/** An epoch second as the local wall clock a person reads, `HH:MM`. */
export const wallClock = (epochSeconds: number) => {
  const date = new Date(epochSeconds * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/**
 * The five-hour and weekly windows, from the fill the machine calls worth a word. The five-hour one
 * carries the wall clock it resets at, which is when a person can spend again; the weekly one does
 * not, since a week away is not a time of day. A window the host did not report draws nothing, and
 * a window under the threshold draws nothing however low the threshold is set.
 */
const limitAlarms = (windows: PlanReadings["limits"], config: PlanConfig): Part[] => {
  const warn = config.limits?.warn;
  if (warn === undefined || windows === undefined) return [];
  const part = (id: string, label: string, window: RateWindow | undefined, clock: boolean) =>
    window === undefined || window.percent < warn
      ? []
      : [
          {
            id,
            text: `${label} ${Math.floor(window.percent)}%${
              clock && window.resetsAt !== undefined ? ` ↻${wallClock(window.resetsAt)}` : ""
            }`,
            role: "warning" as const,
          },
        ];
  return [
    ...part("limit-5h", "5h", windows.fiveHour, true),
    ...part("limit-7d", "7d", windows.sevenDay, false),
  ];
};

/**
 * The badge: the word a machine calls the account this session is on. It is somebody else's text,
 * so it is cleaned before it lands on the row.
 */
const profilePart = (config: PlanConfig): Part | undefined => {
  const text = sanitizeLabel(config.profile ?? "");
  return text ? { id: "profile", text, short: text, role: "warning" } : undefined;
};

/** Fast mode, named plain after the effort, only when the host is in it and the machine asks. */
const fastPart = (config: PlanConfig, fast: boolean | undefined): Part | undefined =>
  config.fast && fast ? { id: "fast", text: "fast" } : undefined;

/**
 * What the document draws from what the host measured. A host clears a word it cannot read by
 * passing no reading for it, which is how the mod leaves `fast` out.
 */
export const planParts = (config: PlanConfig, readings: PlanReadings = {}): PlanParts => {
  const profile = profilePart(config);
  const fast = fastPart(config, readings.fast);
  return {
    profile,
    statuses: fast ? [fast] : [],
    alarms: limitAlarms(readings.limits, config),
  };
};
