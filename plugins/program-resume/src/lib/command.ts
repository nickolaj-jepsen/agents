/**
 * The command that resumes a session, made from the command Claude Code was started with:
 * `claude --resume <id>` and the flags as they were typed, less the ones that chose a session and
 * the prompt.
 *
 * A flag this table does not hold ends it: whether the word after it is its value or the prompt
 * cannot be known, and a session that comes back with a restriction dropped is worse than one that
 * does not come back. The table is `claude --help` of Claude Code 2.1.358.
 */

/** How a flag takes what follows it, in commander's terms. */
type Arity =
  /** Nothing: `--bare`. */
  | "flag"
  /** The next word, whatever it is: `--model <model>`. */
  | "value"
  /** The next word unless it is a flag: `--debug [filter]`. */
  | "optional"
  /** Every word up to the next flag: `--add-dir <directories...>`. */
  | "many";

type Flag = { arity: Arity; keep: boolean };

const table = (arity: Arity, keep: boolean, names: string[]): [string, Flag][] =>
  names.map((name) => [name, { arity, keep }]);

const FLAGS = new Map<string, Flag>([
  ...table("flag", true, [
    "--allow-account-switch",
    "--allow-dangerously-skip-permissions",
    "--ax-screen-reader",
    "--bare",
    "--brief",
    "--chrome",
    "--dangerously-skip-permissions",
    "--disable-slash-commands",
    "--exclude-dynamic-system-prompt-sections",
    "--ide",
    "--no-chrome",
    "--restricted",
    "--safe-mode",
    "--strict-mcp-config",
    "--verbose",
  ]),
  ...table("value", true, [
    "--agent",
    "--agents",
    "--append-system-prompt",
    "--append-system-prompt-file",
    "--autocompact",
    "--debug-file",
    "--effort",
    "--fallback-model",
    "--model",
    "--permission-mode",
    "--plugin-dir",
    "--plugin-url",
    "--remote-control-session-name-prefix",
    "--setting-sources",
    "--settings",
    "--system-prompt",
    "--system-prompt-file",
    "--system-prompt-snapshot",
  ]),
  ...table("optional", true, ["-d", "--debug", "--prompt-suggestions", "--remote-control"]),
  ...table("many", true, [
    "--add-dir",
    "--allowedTools",
    "--allowed-tools",
    "--betas",
    "--disallowedTools",
    "--disallowed-tools",
    "--mcp-config",
    "--tools",
  ]),
  // What chose the session, or named it: `--resume <id>` says it all now, and the session keeps
  // its name.
  ...table("flag", false, ["-c", "--continue", "--fork-session"]),
  ...table("value", false, ["--session-id", "-n", "--name"]),
  ...table("optional", false, ["-r", "--resume", "--from-pr"]),
]);

/**
 * Flags that start something a resume cannot repeat: another place to run (a worktree, the cloud,
 * the background, Desktop) or a run with no person at it.
 */
const ELSEWHERE = new Set([
  "--bg",
  "--background",
  "--cloud",
  "--desktop",
  "--environment",
  "--file",
  "--teleport",
  "--tmux",
  "-w",
  "--worktree",
  "-p",
  "--print",
]);

export type Resume =
  /** `carried` counts the words kept from the launch: none means nothing depends on where it runs. */
  { argv: string[]; carried: number } | { refused: string };

const isFlag = (word: string | undefined): word is string =>
  word !== undefined && word.startsWith("-") && word !== "-";

/**
 * The resume command for a session, from the launch as typed: the program's name, then its words.
 */
export function resumeCommand(launch: readonly string[], sessionId: string): Resume {
  const [program, ...words] = launch;
  if (program === undefined)
    return { refused: "the command Claude Code was started with is empty" };
  const kept: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    // Everything after `--` is the prompt.
    if (word === "--") break;
    // A word that is no flag is the prompt, which the session already holds.
    if (!isFlag(word)) continue;
    const eq = word.startsWith("--") ? word.indexOf("=") : -1;
    const name = eq < 0 ? word : word.slice(0, eq);
    if (ELSEWHERE.has(name))
      return { refused: `Claude Code was started with \`${name}\`, which a resume cannot repeat` };
    const flag = FLAGS.get(name);
    if (!flag) return { refused: `what \`${name}\` takes is not known to this plugin` };
    const taken = [word];
    const next = words[i + 1];
    if (eq >= 0) {
      if (flag.arity === "flag") return { refused: `\`${name}\` was given a value` };
      // `--add-dir=a b`: whether `b` is another directory or the prompt is the parser's to know.
      if (flag.arity === "many" && next !== undefined && !isFlag(next) && next !== "--")
        return { refused: `what follows \`${word}\` cannot be told from a prompt` };
    } else if (flag.arity === "value") {
      if (next === undefined) return { refused: `\`${name}\` has no value` };
      taken.push(next);
    } else if (flag.arity === "optional") {
      if (next !== undefined && !isFlag(next) && next !== "--") taken.push(next);
    } else if (flag.arity === "many") {
      for (let j = i + 1; j < words.length; j++) {
        const value = words[j] as string;
        if (isFlag(value) || value === "--") break;
        taken.push(value);
      }
      if (taken.length === 1) return { refused: `\`${name}\` has no value` };
    }
    i += taken.length - 1;
    if (flag.keep) kept.push(...taken);
  }
  return { argv: [program, "--resume", sessionId, ...kept], carried: kept.length };
}

/** One word as a shell would need it typed, for showing a command to a person. */
const quoted = (word: string) =>
  /^[A-Za-z0-9_/.:=@%+,-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;

/** A command as one line a person can read, and paste. */
export const shown = (argv: readonly string[]) => argv.map(quoted).join(" ");
