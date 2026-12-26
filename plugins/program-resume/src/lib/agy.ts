/**
 * Pure helpers for building Antigravity's OSC 7577 resume argv and parsing ancestor process info.
 */

export const AGY_TOKEN_ENV = "AGY_OSC7577_TOKEN";
export const AGY_ARGV_ENV = "AGY_PROGRAM_RESUME_ARGV";

/** Flags that run non-interactively: a resume cannot repeat them. */
const NON_INTERACTIVE_FLAGS = new Set(["-p", "--print", "--prompt"]);
/** Bare flags that choose a session and must be stripped. */
const SESSION_BARE_FLAGS = new Set(["-c", "--continue"]);
/** Flags that choose a session with an optional/value argument and must be stripped. */
const SESSION_VALUE_FLAGS = new Set(["-r", "--resume", "--conversation"]);
/** Flags that carry an initial interactive prompt and must be stripped with their value. */
const PROMPT_VALUE_FLAGS = new Set(["-i", "--prompt-interactive"]);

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
 * Splits Linux `/proc/<pid>/cmdline` into arguments, preserving empty-string arguments
 * (dropping only the trailing NUL terminator).
 */
export function parseProcCmdline(raw: string): string[] {
  if (raw === "") return [];
  const trimmed = raw.endsWith("\0") ? raw.slice(0, -1) : raw;
  return trimmed.split("\0");
}

/** Extracts `ppid` from Linux `/proc/<pid>/stat`, returning `null` if malformed. */
export function parseProcStatPpid(stat: string): number | null {
  const closeParen = stat.lastIndexOf(")");
  if (closeParen === -1) return null;
  const after = stat.slice(closeParen + 2).split(" ");
  const raw = after[1];
  if (!raw || !/^\d+$/.test(raw)) return null;
  const ppid = Number.parseInt(raw, 10);
  return Number.isSafeInteger(ppid) ? ppid : null;
}

/**
 * Parses one line of macOS `ps -o ppid=,args= -p <pid>`.
 * When `args` contains whitespace (`hasArgs: true`), flags cannot be recovered reliably because
 * `ps` joins arguments with spaces.
 */
export function parseMacPsLine(
  raw: string,
): { ppid: number; program: string; hasArgs: boolean } | null {
  const line = raw.trim();
  const match = /^(\d+)\s+(.*)$/.exec(line);
  if (!match) return null;
  const ppid = Number.parseInt(match[1]!, 10);
  if (!Number.isSafeInteger(ppid)) return null;
  const args = match[2]!.trim();
  if (!args) return null;
  const ws = args.search(/\s/);
  if (ws === -1) return { ppid, program: args, hasArgs: false };
  return { ppid, program: args.slice(0, ws), hasArgs: true };
}

/**
 * Builds the resume argv for an Antigravity conversation: keeps the program and non-session
 * flags, drops session/prompt flags (`-c`/`--continue`, `-r`/`--resume`/`--conversation`,
 * `-i`/`--prompt-interactive`), stops flag parsing at `--`, and returns `null` for
 * non-interactive launches (`-p`/`--print`/`--prompt`).
 */
export function buildAgyResumeArgv(
  baseArgv: readonly string[],
  conversationId: string,
): string[] | null {
  const [program, ...rest] = baseArgv.length > 0 ? baseArgv : ["agy"];
  const kept: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (word === "--") {
      kept.push(...rest.slice(i));
      break;
    }
    const eq = word.startsWith("-") && word !== "-" ? word.indexOf("=") : -1;
    const name = eq > 0 ? word.slice(0, eq) : word;
    if (NON_INTERACTIVE_FLAGS.has(name)) return null;
    if (SESSION_BARE_FLAGS.has(name)) continue;
    if (SESSION_VALUE_FLAGS.has(name)) {
      if (eq < 0) {
        const next = rest[i + 1];
        if (next !== undefined && !next.startsWith("-")) i += 1;
      }
      continue;
    }
    if (PROMPT_VALUE_FLAGS.has(name)) {
      if (eq < 0 && i + 1 < rest.length) i += 1;
      continue;
    }
    kept.push(word);
  }
  return [program as string, "--resume", conversationId, ...kept];
}
