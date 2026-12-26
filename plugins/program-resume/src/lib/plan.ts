/**
 * What the terminal should hold for a session, and what `/program-resume` says about it.
 *
 * Every reason reads after "because": it is what the command prints when nothing is reported.
 */
import { resumeCommand, shown } from "./command.ts";
import { resumeDir, type Launch } from "./host.ts";
import { unreportable, type Command } from "./report.ts";

/** The process, as far as a report depends on it. */
export type Process = {
  /** Why nothing is ever reported from this process, when that is so. */
  silent?: string;
  /** The command Claude Code was started with, as typed. */
  launch: Launch;
  /** The directory it was started in: what a relative path in a flag is relative to. */
  startDir: string;
};

/** The conversation the process is on now. */
export type Session = {
  id: string;
  /** The directory the session started in. */
  cwd: string;
  /** Its transcript file, which says where it is filed. */
  transcript?: string;
  /** Whether it holds a message: an empty session left no transcript to resume. */
  hasMessages: boolean;
};

export type Want = { command: Command } | { nothing: string };

/** The command the terminal should hold for this session, or why it should hold none. */
export function want(process: Process, session: Session | undefined): Want {
  if (process.silent) return { nothing: process.silent };
  if ("refused" in process.launch) return { nothing: process.launch.refused };
  if (!session) return { nothing: "the session is not known yet" };
  if (!session.hasMessages) return { nothing: "the session has no messages yet" };
  const resume = resumeCommand(process.launch.launch, session.id);
  if ("refused" in resume) return { nothing: resume.refused };
  const cwd = resumeDir(session, process.startDir);
  // A relative path in a flag means what it meant only from where it was typed.
  if (cwd !== process.startDir && resume.carried > 0)
    return {
      nothing: `the session belongs to ${cwd}, and the flags Claude Code was started with were typed in ${process.startDir}`,
    };
  const command = { argv: resume.argv, cwd };
  const why = unreportable(command);
  return why ? { nothing: why } : { command };
}

export function sameCommand(a: Command | null, b: Command | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.cwd !== b.cwd) return false;
  if (a.argv.length !== b.argv.length) return false;
  return a.argv.every((word, i) => word === b.argv[i]);
}

/**
 * Text as a markdown code span, which the transcript sets as it was typed: a `*` in a flag stays a
 * `*`. The fence is one backtick longer than any run of them inside.
 */
function code(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

/**
 * What `/program-resume` prints, as the markdown the transcript renders: the command the terminal
 * holds, or why it holds none. Claude Code puts the plugin's name before it.
 */
export function describe(state: {
  sent: Command | null;
  /** Why nothing is reported, when nothing is. */
  nothing?: string;
  /** What went wrong the last time a report was written. */
  failed?: string;
  /** Why the terminal's token is still in the environment, when it is. */
  exposed?: string;
}): string {
  const warning = state.exposed
    ? `\n\nThe terminal's token could not be taken out of the environment, so what Claude Code starts can report a command of its own: ${state.exposed}`
    : "";
  if (state.failed) return `The report could not be written: ${state.failed}${warning}`;
  if (state.sent) {
    const where = state.sent.cwd === undefined ? "" : `\n  in ${code(state.sent.cwd)}`;
    return `The terminal was told how to bring this session back.\n  ${code(shown(state.sent.argv))}${where}${warning}`;
  }
  return `Nothing is reported, because ${state.nothing ?? "the session is not known yet"}.${warning}`;
}
