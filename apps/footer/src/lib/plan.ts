/**
 * The plan windows a Claude mod is shown, mapped onto the row's own reading: `$.session.usage()`
 * answers `rateLimits` as a list of `{ kind, percentUsed, resetsAt }`, where `kind` is a window's
 * name and `resetsAt` an ISO 8601 instant.
 *
 * Two of those kinds are a person's plan — the five-hour window and the weekly one — and both are
 * handed on as they were measured: a window the host reported at 0% is a reading of nothing used,
 * and a window it did not report is absent, never a zero. `spend_limit` is a Claude gateway's own
 * estimate for one API account, not a plan window, and any other name is a host's business this
 * row knows nothing about: both are dropped rather than drawn as a plan.
 */
import type { PlanReadings, RateWindow } from "@agents/status/plan.ts";

/** One window as `$.session.usage()` and `session.measure` report it. */
export type RateLimitLike = {
  /** `five_hour`, `seven_day`, or a gateway's `spend_limit`. */
  kind: string;
  /** How much of the window is used, 0 to 100, past 100 on an exceeded limit. */
  percentUsed: number;
  /** When the window resets, as an ISO 8601 timestamp. */
  resetsAt?: string;
};

/** The plan's two windows, or nothing where the host reported neither. */
export const planWindows = (
  limits: readonly RateLimitLike[] | undefined,
): PlanReadings["limits"] => {
  if (!limits || limits.length === 0) return undefined;
  const window = (kind: string): RateWindow | undefined => {
    const found = limits.find((entry) => entry.kind === kind);
    if (!found) return undefined;
    const { percentUsed } = found;
    if (typeof percentUsed !== "number" || !Number.isFinite(percentUsed) || percentUsed < 0)
      return undefined;
    // An instant the host could not spell is a window with no reset time, not a bad window.
    const resetsAt = typeof found.resetsAt === "string" ? Date.parse(found.resetsAt) : Number.NaN;
    return {
      percent: percentUsed,
      ...(Number.isFinite(resetsAt) ? { resetsAt: resetsAt / 1000 } : {}),
    };
  };
  const fiveHour = window("five_hour");
  const sevenDay = window("seven_day");
  if (!fiveHour && !sevenDay) return undefined;
  return { ...(fiveHour ? { fiveHour } : {}), ...(sevenDay ? { sevenDay } : {}) };
};

/** How much of a configuration file is read: more than a document of these words can need. */
export const PLAN_MAX_BYTES = 64 * 1024;
