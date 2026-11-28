/**
 * The words a machine adds to the row, and nothing else: which profile the session is on, whether
 * fast mode is named, and when a rate-limit window is worth warning about. They are the three
 * readings the line's own host reports but that mean something only to a person with more than one
 * account or a limit to watch, so the public command draws none of them unless a configuration asks
 * for it — the neutral configuration is exactly today's row.
 *
 * It is read from the file `$CLAUDE_FOOTER_CONFIG` names, as JSON, and validated at that boundary: a
 * field that does not parse is reported (`claude-footer --check-config`) and the neutral value stands
 * in for it, so a typo costs an optional word rather than the line. Which file a session reads is the
 * machine's business — a profile of its own can point at a file of its own.
 *
 * ```json
 * { "profile": "work", "fast": true, "limits": { "warn": 70 } }
 * ```
 */
export type FooterConfig = {
  /** The badge a session's account is known by, drawn first; nothing when undefined. */
  profile: string | undefined;
  /** Whether fast mode is named after the effort; the word itself is the neutral `fast`. */
  fast: boolean;
  /** The fill at which a rate-limit window is worth a warning, when limits are shown at all. */
  limits: { warn: number } | undefined;
};

/** A limit is worth a word from this much of the window used, unless a machine says otherwise. */
export const DEFAULT_LIMIT_WARN = 70;

/** The row everyone gets: none of the three words. */
export const NEUTRAL: FooterConfig = { profile: undefined, fast: false, limits: undefined };

/** One thing that did not parse, and what the neutral value stands in for. */
export type ConfigProblem = { where: string; problem: string };

export type ConfigResult = { config: FooterConfig; problems: ConfigProblem[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A percentage, as a host reports one. */
const percent = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
    ? value
    : undefined;

/** What the command makes of a parsed configuration document, and what it had to refuse. */
export const parseConfig = (value: unknown): ConfigResult => {
  const config: FooterConfig = { ...NEUTRAL };
  const problems: ConfigProblem[] = [];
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

/** The configuration file's text, parsed and validated; absent text is the neutral configuration. */
export const readConfig = (text: string | undefined): ConfigResult => {
  if (text === undefined) return { config: NEUTRAL, problems: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      config: NEUTRAL,
      problems: [{ where: "", problem: `not JSON: ${(error as Error).message}` }],
    };
  }
  return parseConfig(parsed);
};
