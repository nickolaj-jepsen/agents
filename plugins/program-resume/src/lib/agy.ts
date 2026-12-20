/**
 * Pure helpers for building Antigravity's OSC 7577 resume argv.
 */

export const AGY_TOKEN_ENV = "AGY_OSC7577_TOKEN";
export const AGY_ARGV_ENV = "AGY_PROGRAM_RESUME_ARGV";

/** Flags that choose a session and must be stripped before adding `--resume <id>`. */
const SESSION_VALUE_FLAGS = new Set(["-r", "--resume", "--conversation"]);

/** Parses `AGY_PROGRAM_RESUME_ARGV` as a non-empty JSON array of strings. */
export function parseStatedArgv(raw: string | undefined): string[] | null {
  if (!raw?.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    if (!parsed.every((item): item is string => typeof item === "string")) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Builds the resume argv for an Antigravity conversation: keeps the program and non-session
 * flags, drops any existing `--resume`/`-r`/`--conversation` pair, and appends `--resume <id>`.
 */
export function buildAgyResumeArgv(baseArgv: readonly string[], conversationId: string): string[] {
  const [program, ...rest] = baseArgv.length > 0 ? baseArgv : ["agy"];
  const kept: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (SESSION_VALUE_FLAGS.has(word)) {
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith("-")) i += 1;
      continue;
    }
    if (word.startsWith("--resume=") || word.startsWith("--conversation=")) continue;
    kept.push(word);
  }
  return [program as string, "--resume", conversationId, ...kept];
}
