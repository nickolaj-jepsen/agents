/**
 * The Claude Code mod of program-resume: it tells the terminal which command brings the session
 * back (the Program Resume Protocol, OSC 7577), and takes that back when the session is over.
 *
 * A terminal that resumes programs puts a token in `OSC7577_TOKEN`. The mod takes it out of the
 * environment at its first event (an MCP server about to start, a session starting), so nothing
 * Claude Code starts can register a command of its own, and signs each report with it. A report is
 * written once the session holds a message, again when the session changes (`/clear`, `/resume`,
 * `/branch`), and cleared when the person quits. When the terminal goes away, or Claude Code is
 * told to stop, the record is left: that is when it is needed.
 *
 * What to report, and why not, is `lib/`'s; this file learns the facts and does the writing.
 */
import { atom, read, update } from "claude-code";
import type { EngineInterface, Register } from "claude-code";

import type { Live, Memo } from "./claude/types.d.ts";
import { launchOf, parseProbe, PROBE } from "./lib/host.ts";
import { describe, sameCommand, want, type Want } from "./lib/plan.ts";
import { sequence, type Command } from "./lib/report.ts";

const COMMAND = "program-resume";

// Each is kept twice. A reload of the module drops its variables and keeps the state; `/clear`,
// `/resume` and `/branch` drop the state and keep the variables. Neither is a file.
const memoAtom = atom({ plugin: "program-resume", key: "memo" } as const, null);
const liveAtom = atom({ plugin: "program-resume", key: "live" } as const, null);
let memo: Memo | undefined;
let live: Live | undefined;
/**
 * Whether the session is still to get its first message. Only then does a kept row cost a look at
 * the transcript: `session.append` fires for every row of every conversation.
 */
let isWaiting = false;
/** The sync under way, and whether something changed since it read the session. */
let syncing: Promise<void> | undefined;
let isStale = false;
/** The env-take under way, so overlapping startup hooks share one read-and-unset. */
let taking: Promise<void> | undefined;
/** What was taken out of the environment, until the process is learned. Held nowhere else. */
let taken: Pick<Memo, "token" | "exposed" | "stated"> | undefined;

const NO_SESSION: Live = { session: null, sent: null, failed: null };

/**
 * Fills in what a reload dropped. The events of a start overlap, and another may have learned the
 * process or the session while this one read: each is set only if it is still missing then.
 * `x ??= await y` looks before it waits, and would put nothing over what the other learned.
 */
async function recallState($: EngineInterface): Promise<void> {
  if (memo && live) return;
  const [keptMemo, keptLive] = [await read($, memoAtom), await read($, liveAtom)];
  memo ??= keptMemo ?? undefined;
  live ??= keptLive ?? undefined;
}

async function keepState($: EngineInterface): Promise<void> {
  const kept = { memo, live };
  if (kept.memo) await update($, memoAtom, () => kept.memo ?? null);
  if (kept.live) await update($, liveAtom, () => kept.live ?? null);
}

const wantOf = (m: Memo, l: Live | undefined): Want =>
  want(
    { silent: m.silent ?? undefined, launch: m.launch, startDir: m.startDir },
    l?.session ?? undefined,
  );

/** Why this process reports nothing whatever its session, if so. */
async function silenceOf(
  $: EngineInterface,
  e: { surface: string | null; isInteractive: boolean },
  token: string | null,
): Promise<string | null> {
  if (!e.isInteractive || e.surface !== "terminal")
    return "this is not an interactive terminal session";
  if (token === null) return "the terminal offers no program resume (`OSC7577_TOKEN` is not set)";
  // A multiplexer hands the token on from the pane it was started in and swallows the report.
  if (await $.env.get("TMUX")) return "tmux does not pass the report on to the terminal";
  if (await $.env.get("STY")) return "screen does not pass the report on to the terminal";
  return null;
}

/**
 * Takes out of the environment what is about this process alone, wherever it is found there: at
 * the start, and after the mod put it back for a restart that did not come. Whatever Claude Code
 * starts from here on (a Bash command, a hook, an MCP server) inherits neither.
 *
 * The terminal's token: a child that kept it could register a command the terminal later runs with
 * the person's full rights. The launcher's statement: a Claude Code started further down, in a
 * terminal of its own, would report this one's command.
 */
async function takeFromEnvOnce($: EngineInterface): Promise<void> {
  await recallState($);
  const token = (await $.env.get("OSC7577_TOKEN")) || null;
  const stated = (await $.env.get("CLAUDE_PROGRAM_RESUME_ARGV")) || null;
  // Record before awaiting `env.set`: anything that wakes while unset is in flight still sees it.
  if (!memo) {
    taken = {
      token: token ?? taken?.token ?? null,
      exposed: taken?.exposed ?? null,
      stated: stated ?? taken?.stated ?? null,
    };
  }
  let exposed: string | null = null;
  if (token !== null) {
    // An organization's settings can hold the write: it resolves, with the reason.
    const unset = await $.env
      .set("OSC7577_TOKEN", undefined)
      .catch((error: unknown) => ({ deny: String(error) }));
    exposed = unset.deny ?? null;
  }
  if (stated !== null)
    await $.env.set("CLAUDE_PROGRAM_RESUME_ARGV", undefined).catch(() => undefined);
  if (memo) {
    // Put back and found again: all that can differ is whether the write was held.
    if (token !== null) memo = { ...memo, exposed };
    return;
  }
  taken = {
    token: token ?? taken?.token ?? null,
    exposed: token === null ? (taken?.exposed ?? null) : exposed,
    stated: stated ?? taken?.stated ?? null,
  };
}

function takeFromEnv($: EngineInterface): Promise<void> {
  if (taking) return taking;
  const run = takeFromEnvOnce($).finally(() => {
    if (taking === run) taking = undefined;
  });
  taking = run;
  return run;
}

/** Puts back what the mod took: for a Claude Code that starts itself again, and a mod turned off. */
async function putBackEnv($: EngineInterface): Promise<void> {
  if (memo?.token) await $.env.set("OSC7577_TOKEN", memo.token).catch(() => undefined);
  if (memo?.stated)
    await $.env.set("CLAUDE_PROGRAM_RESUME_ARGV", memo.stated).catch(() => undefined);
}

/** What the process is: learned once, since none of it changes while Claude Code runs. */
async function learnProcess(
  $: EngineInterface,
  e: { cwd: string; surface: string | null; isInteractive: boolean },
): Promise<void> {
  await takeFromEnv($);
  if (memo) return;
  const { token, exposed, stated } = taken ?? { token: null, exposed: null, stated: null };
  const silent = await silenceOf($, e, token);
  let pid: number | null = null;
  let launch: Memo["launch"] = { refused: "the pid of Claude Code could not be read" };
  if (silent === null) {
    const probe = await $.process.run([...PROBE], { timeoutMs: 5000 }).catch(() => undefined);
    const host = probe?.exitCode === 0 ? parseProbe(probe.stdout) : undefined;
    if (host) {
      pid = host.pid;
      launch = launchOf(
        { argv: stated ?? undefined, configDir: await $.env.get("CLAUDE_CONFIG_DIR") },
        host,
      );
    }
  }
  memo = { token, exposed, stated, silent, pid, launch, startDir: e.cwd };
  taken = undefined;
}

/** Writes one report to the terminal Claude Code runs in, and remembers what it now holds. */
async function writeReport($: EngineInterface, what: Command | "clear"): Promise<void> {
  if (!memo || memo.token === null || memo.pid === null) return;
  const time = Math.floor((await $.clock.now()) / 1000);
  const bytes = await sequence({ pid: memo.pid, time }, what, memo.token);
  // A child of Claude Code keeps its terminal, which the mod itself cannot open. One write of
  // the whole sequence lands between two of Claude Code's own.
  const run = await $.process
    .run(["sh", "-c", "cat > /dev/tty"], { stdin: bytes, timeoutMs: 1000 })
    .catch((error: unknown) => ({ exitCode: -1, stderr: String(error) }));
  const sent = what === "clear" ? null : { argv: [...what.argv], cwd: what.cwd };
  live =
    run.exitCode === 0
      ? { ...(live ?? NO_SESSION), sent, failed: null }
      : {
          ...(live ?? NO_SESSION),
          failed: run.stderr.trim() || `sh exited with ${run.exitCode}`,
        };
  $.ui.log(
    `program-resume: ${what === "clear" ? "clear" : "report"} ${run.exitCode === 0 ? "written" : `failed: ${live.failed}`}`,
    { to: "debug" },
  );
}

/** Brings the terminal's record in line with the session: a report when it changed, a clear when it ended. */
async function syncOnce($: EngineInterface): Promise<void> {
  if (!memo || !live) return;
  const wanted = wantOf(memo, live);
  if ("command" in wanted) {
    if (!sameCommand(live.sent, wanted.command)) await writeReport($, wanted.command);
  } else if (live.sent) await writeReport($, "clear");
  isWaiting = memo.silent === null && live.session !== null && !live.session.hasMessages;
  await keepState($);
}

async function syncUntilSettled($: EngineInterface): Promise<void> {
  try {
    do {
      isStale = false;
      await syncOnce($);
    } while (isStale);
  } finally {
    // In the same step as the last look at `isStale`: a caller after it starts a sync of its own.
    syncing = undefined;
  }
}

/**
 * One sync at a time. Two events that meet (a session starting, and the process learning what it
 * is) would each find nothing sent and write the same report; the second joins the first, which
 * goes round once more for what changed meanwhile.
 */
function syncRecord($: EngineInterface): Promise<void> {
  if (syncing) isStale = true;
  else syncing = syncUntilSettled($);
  return syncing;
}

/** A session started, or took the place of another: which one, and whether it can be resumed yet. */
async function noteSession(
  $: EngineInterface,
  e: { session_id: string; transcript_path: string; cwd: string },
): Promise<void> {
  await recallState($);
  const before = live?.session;
  const isSame = before?.id === e.session_id;
  // A session with no message has left no transcript, and `claude --resume` finds nothing of it.
  const hasMessages =
    (isSame && before.hasMessages) || (await $.fs.exists(e.transcript_path).catch(() => false));
  live = {
    ...(live ?? NO_SESSION),
    failed: isSame ? (live?.failed ?? null) : null,
    session: {
      id: e.session_id,
      // A compaction starts no new session: where this one began is where it is filed.
      cwd: isSame ? before.cwd : e.cwd,
      transcript: e.transcript_path,
      hasMessages,
    },
  };
  await syncRecord($);
}

/** A row was kept while the session had no message: it may be the one that makes it resumable. */
async function noteRow($: EngineInterface, door: string): Promise<void> {
  const session = live?.session;
  if (!live || !session || session.hasMessages) {
    isWaiting = false;
    return;
  }
  const hasMessages = session.transcript
    ? await $.fs.exists(session.transcript).catch(() => false)
    : door === "prompt" || door === "command";
  if (!hasMessages) return;
  live = { ...live, session: { ...session, hasMessages: true } };
  await syncRecord($);
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    // Before anything else starts: the token leaves the environment here.
    await learnProcess($, e);
    const started = await next(e);
    // A later `session.start` (an enable, a reload) registers again; the engine replaces the name.
    await $.command
      .register({
        name: COMMAND,
        description: "Show the command the terminal was given to bring this session back",
        immediate: true,
        isTerminalOnly: true,
      })
      .catch((error: unknown) =>
        $.ui.log(`program-resume: /${COMMAND} not registered: ${String(error)}`, { to: "debug" }),
      );
    // Turned on in a session already running, no `classic.SessionStart` says which it is: its
    // next prompt makes it resumable.
    if (!live) {
      const id = await $.session.id();
      // It may have come while the id was asked for, and it knows the transcript too.
      live ??= { ...NO_SESSION, session: { id, cwd: e.cwd, hasMessages: false } };
    }
    await syncRecord($);
    return started;
  });

  // The one event that names the session at once: at the start, and after `/clear`, `/resume` and
  // `/branch`, where `$.session.id()` still answers the session before for a while.
  on("classic.SessionStart", async ($, e, next) => {
    // The person's own `SessionStart` hooks run beneath this one: they start without the token.
    await takeFromEnv($);
    const result = await next(e);
    await noteSession($, e);
    return result;
  });

  // Claude Code asks before it starts each MCP server, and the first is started before the session
  // is: the server is started once the token is out of the environment.
  on("mcp.connect", async ($, e, next) => {
    await takeFromEnv($);
    return next(e);
  });

  on("session.append", async ($, e, next) => {
    const stored = await next(e);
    if (
      isWaiting &&
      e.agentId === undefined &&
      (e.message.type === "user" || e.message.type === "assistant")
    )
      await noteRow($, e.door);
    return stored;
  });

  on("session.end", async ($, e, next) => {
    await taking?.catch(() => undefined);
    await recallState($);
    // A report on its way is written first: what follows is said about the terminal's last word.
    await syncing?.catch(() => undefined);
    const shouldPutBack = e.reason === "other" || e.reason === "unload";
    if (e.reason !== "other") {
      // The person quit, or the conversation gave way to another: this command is no longer right.
      if (live?.sent) await writeReport($, "clear");
      if (e.reason === "clear" || e.reason === "resume") {
        // Keep `sent` if clearing failed so the next sync retries it; drop any stale failure.
        live = { ...NO_SESSION, sent: live?.sent ?? null };
        isWaiting = false;
      }
      await keepState($);
    }
    const result = await next(e);
    // Put back after downstream SessionEnd hooks so they do not observe the token.
    if (shouldPutBack) await putBackEnv($);
    return result;
  });

  on("command.run", { command: COMMAND }, async ($) => {
    await recallState($);
    const wanted = memo ? wantOf(memo, live) : undefined;
    return {
      text: describe({
        sent: live?.sent ?? null,
        nothing: wanted && "nothing" in wanted ? wanted.nothing : undefined,
        failed: live?.failed ?? undefined,
        exposed: memo?.exposed ?? undefined,
      }),
      isTextDisplayOnly: true as const,
    };
  }).catch((_$, _e, next) => ({ text: `program-resume: ${String(next.error)}` }));
};
