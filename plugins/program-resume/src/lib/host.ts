/**
 * What the mod has to learn about the process it runs in, which the mods API does not say: Claude
 * Code's pid, and the command it was started with.
 *
 * A launcher that starts Claude Code with flags of its own, or under another name, states the
 * command as typed in `CLAUDE_PROGRAM_RESUME_ARGV`; without one it is read back from the process.
 */

/** A launcher's own name and the words typed after it, as a JSON array of strings. */
export const ARGV_ENV = "CLAUDE_PROGRAM_RESUME_ARGV";
/** Where Claude Code keeps its sessions when it is not `~/.claude`: the terminal resumes without it. */
export const CONFIG_ENV = "CLAUDE_CONFIG_DIR";

/**
 * One `sh` run by the mod, whose parent is Claude Code itself: its pid, then its command line.
 * Linux keeps the arguments apart (`/proc/<pid>/cmdline`, NUL between them, read as hex so no byte
 * is lost); elsewhere `ps` joins them with spaces.
 */
export const PROBE = [
  "sh",
  "-c",
  'echo "$PPID"; if [ -r "/proc/$PPID/cmdline" ]; then echo proc; od -An -v -tx1 "/proc/$PPID/cmdline"; else echo ps; ps -o args= -p "$PPID"; fi',
] as const;

export type Host = {
  /** Claude Code's pid: the owner of the record. */
  pid: number;
  /** The words after the program's name, or why they cannot be read back. */
  args: readonly string[] | { unknown: string };
};

type FatalTextDecoderCtor = new (label?: string, options?: { fatal?: boolean }) => TextDecoder;

/** The probe's output as a host, or undefined when it is not the probe's. */
export function parseProbe(stdout: string): Host | undefined {
  const [first = "", kind, ...rest] = stdout.split("\n");
  if (!/^[1-9][0-9]*$/.test(first)) return undefined;
  const pid = Number(first);
  if (kind === "proc") {
    const hex = rest.join(" ").trim();
    const pairs = hex === "" ? [] : hex.split(/\s+/);
    if (pairs.some((pair) => !/^[0-9a-f]{2}$/i.test(pair))) return undefined;
    const bytes = pairs.map((pair) => Number.parseInt(pair, 16));
    if (bytes.length === 0)
      return { pid, args: { unknown: "the command line of Claude Code is empty" } };
    // Each argument in /proc/<pid>/cmdline ends in a NUL, the last one too.
    if (bytes.at(-1) !== 0) return undefined;
    let text: string;
    try {
      const Decoder = TextDecoder as unknown as FatalTextDecoderCtor;
      text = new Decoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
    } catch {
      return {
        pid,
        args: { unknown: "an argument Claude Code was started with is not valid UTF-8" },
      };
    }
    const argv = text.split("\0").slice(0, -1);
    if (argv.length === 0)
      return { pid, args: { unknown: "the command line of Claude Code is empty" } };
    return { pid, args: argv.slice(1) };
  }
  if (kind === "ps") {
    const line = rest.join("\n").trim();
    if (line === "")
      return { pid, args: { unknown: "the command line of Claude Code could not be read" } };
    // One word is the program alone. More, and a space may sit inside an argument or between two.
    return /\s/.test(line)
      ? {
          pid,
          args: {
            unknown: `the flags Claude Code was started with cannot be read back on this system (a launcher can state them in \`${ARGV_ENV}\`)`,
          },
        }
      : { pid, args: [] };
  }
  return undefined;
}

export type Launch = { launch: string[] } | { refused: string };

/**
 * The command Claude Code was started with, as typed: a launcher's statement first, else `claude`
 * and the process's own arguments.
 */
export function launchOf(env: { argv?: string; configDir?: string }, host: Host): Launch {
  if (env.argv) {
    let stated: unknown;
    try {
      stated = JSON.parse(env.argv);
    } catch {
      stated = undefined;
    }
    if (
      !Array.isArray(stated) ||
      stated.length === 0 ||
      !stated.every((word): word is string => typeof word === "string")
    )
      return { refused: `\`${ARGV_ENV}\` is not a JSON array of strings` };
    return { launch: stated };
  }
  // Another config folder is part of how it was started, and no flag can carry it.
  if (env.configDir)
    return {
      refused: `\`${CONFIG_ENV}\` is set, and no launcher states the command in \`${ARGV_ENV}\``,
    };
  if (!Array.isArray(host.args)) return { refused: (host.args as { unknown: string }).unknown };
  return { launch: ["claude", ...host.args] };
}

/** The folder Claude Code files a directory's sessions under: every other character a dash. */
const projectFolder = (dir: string) => dir.replace(/[^A-Za-z0-9]/g, "-");

/**
 * The directory to resume a session in: the one its transcript is filed under, of the one it
 * started in and the one Claude Code was started in. A session that moved into a worktree is
 * still filed where it began.
 */
export function resumeDir(session: { cwd: string; transcript?: string }, startDir: string): string {
  const folder = session.transcript?.split("/").at(-2);
  if (folder === undefined) return session.cwd;
  return [session.cwd, startDir].find((dir) => projectFolder(dir) === folder) ?? session.cwd;
}
