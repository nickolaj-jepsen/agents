/**
 * The words a machine adds to the row, and nothing else: which profile the session is on, whether
 * fast mode is named, and when a rate-limit window is worth warning about. They are the three
 * readings a status line's host reports but that mean something only to a person with more than one
 * account or a limit to watch, so the public command draws none of them unless a configuration asks
 * for it — the neutral configuration is exactly today's row.
 *
 * The document and its validation are the row's own (`@agents/status/plan.ts`), shared with the mod
 * that draws Claude's prompt hint row, so one file on a machine says the same thing to both. What
 * this file holds is the command's own names for it: `apps/claude-footer` reads the file
 * `$CLAUDE_FOOTER_CONFIG` names on every refresh, and `--check-config` reports what it understood.
 *
 * ```json
 * { "profile": "work", "fast": true, "limits": { "warn": 70 } }
 * ```
 */
export type {
  PlanConfig as FooterConfig,
  PlanProblem as ConfigProblem,
  PlanResult as ConfigResult,
} from "@agents/status/plan.ts";
export { DEFAULT_LIMIT_WARN } from "@agents/status/plan.ts";
export { NEUTRAL_PLAN as NEUTRAL } from "@agents/status/plan.ts";
export {
  parsePlanConfig as parseConfig,
  readPlanConfig as readConfig,
} from "@agents/status/plan.ts";
