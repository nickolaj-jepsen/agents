/**
 * pi's footer, drawn where Claude puts its hint under the prompt (`PromptHint`).
 *
 * The engine's own line is kept as it draws it — the permission-mode pill, `? for shortcuts`,
 * `esc to interrupt` — with the footer's row under it, full width: the model (and the effort it is
 * answering at) on the left, the context, the cost, the checkout and its branch on the right, as
 * pi's footer has them. The words, the colours and the order in which a narrow row gives them away
 * are the shared ones (`@agents/status`), and each control is the canonical command rather than a
 * copy of a menu: the model opens Claude's model picker, the effort its effort picker, the checkout
 * `/open`, the branch `/git`.
 *
 * What a mod is told is less than pi is told (`lib/row.ts` lists what is missing and why), so the
 * provider label and the speed the pi footer draws have no part here: nothing is invented to fill
 * the row. The pull request's glyph and its checks' mark are read with `gh`, off the frame. Where
 * pi leads with its provider the row leads with the machine's profile badge and then the permission mode (unless `default`) in the glyph and colour of the engine's own
 * line above (`⏸ plan`, `⏵⏵ auto`). The mode is no control: a mod reads it, and no mods API sets it.
 * The prompt cache's word is `cache cold` once it has expired, where pi says `cache N%`. Fast mode is one of those gaps, and a
 * deliberate one: no mods API reports whether a session is in it, so the row never says it.
 *
 * A machine may add words of its own through the file `$CLAUDE_FOOTER_CONFIG` names
 * (`@agents/status/plan.ts`): the profile a session is
 * on and the fill at which a plan's window is worth a warning. It is read once a session, never in a
 * frame, and a document that does not parse costs the word it configures and never the row.
 *
 * The row is drawn before the session has answered: the engine asks for `PromptHint` before, or
 * while, `session.start` runs. Measured on 2.1.335, with a probe that wrote a file from each hook in a
 * `pnpm drive goto footer row` session: the first `PromptHint` render came with `ready` false 22 ms
 * before `session.start` entered, and the next one 15 ms after it. So the data has three ways in —
 * the event's own `cwd` at `session.start`, a load the first frame starts without waiting for it,
 * and the timer and turns after that — and whoever fills it in redraws the row, since a hook after
 * the first frame has drawn would otherwise say nothing on screen until the next turn.
 */
import type { Child, EngineInterface, Register } from "claude-code";
import { engineHost } from "@agents/host/engine.ts";
import { opener } from "@agents/launch/apps.ts";
import { paintLines, stack } from "@agents/kit-core/paint/claude.tsx";
import { withoutRowsOf } from "@agents/kit-core/paint/host.tsx";
import {
  gatherGit,
  lookupIsCurrent,
  lookupPr,
  type GitFilesAsync,
  type PrLookup,
} from "@agents/status/gather.ts";
import { pushedCommit } from "@agents/status/git.ts";
import { NEUTRAL_PLAN, readPlanConfig, type PlanConfig } from "@agents/status/plan.ts";
import { checksAddress, PR_COMMAND, type WatchEvent, type WatchStep } from "./lib/ci.ts";
import { createChecksWatch, type ChecksWatch, type Held } from "./lib/checks-watch.ts";
import { PLAN_MAX_BYTES, planWindows } from "./lib/plan.ts";
import {
  drawnNotices,
  footerRow,
  HIT_CHECKS,
  HIT_EFFORT,
  HIT_GIT,
  HIT_MODEL,
  HIT_OPEN,
  type HostSnapshot,
  type Notices,
} from "./lib/row.ts";

/**
 * Cells the engine keeps at each end of the prompt's rows: two a side. On 2.1.335 the `footer row`
 * snapshots start the row at column 2 and end it at width - 2 (a 70-column screen's row is 68 wide).
 */
const INDENT = 4;
/** How often the row's own readings are read again, in milliseconds: a branch moves without a turn. */
const POLL_MS = 2000;
/**
 * How long before a reading the host refused is asked for again, in milliseconds. A frame comes
 * often (a keystroke in the prompt is one), and none of them may become a request of its own.
 */
const RETRY_MS = 1000;

/** The command each control runs, by the part id the layout carries: pi's own map, Claude's names. */
const COMMAND_OF: Record<string, string> = {
  [HIT_MODEL]: "model",
  [HIT_EFFORT]: "effort",
  [HIT_OPEN]: "open",
  [HIT_GIT]: "git",
};

/** What the row says. The model and the home do not change with a turn; the readings do. */
let host: HostSnapshot = { model: "", cwd: "", home: "" };
/** Replaces `host` through `mutate` and reports whether its serialized snapshot changed. */
function updateHost(mutate: (prev: HostSnapshot) => HostSnapshot): boolean {
  const before = JSON.stringify(host);
  host = mutate(host);
  return JSON.stringify(host) !== before;
}
/** The machine's own words: neutral until its document has been read. */
let plan: PlanConfig = NEUTRAL_PLAN;
let timer: { cancel(): void } | undefined;

/** Whether the model and the checkout have answered: before that a row is worth asking again for. */
let ready = false;
/** The one load in flight, shared by every caller, so a frame never starts a second. */
let loading: Promise<void> | undefined;
/**
 * When the model and the checkout were last asked for, to keep a redrawing row from asking again;
 * undefined until the first ask, which is never throttled.
 */
let askedAt: number | undefined;
/** The child closes asked for and not yet done: the next child opens after them. */
let closing: Promise<void> = Promise.resolve();
/** The session's one `gh pr checks --watch`, made by `watching` at the first event. */
let watch: ChecksWatch | undefined;
/** What the last pull request lookup was made for and said, handed back so a branch is asked once. */
let prMemory: PrLookup | undefined;
/** The lookups, one at a time, so a second sees what the first learned and asks nothing twice. */
let prQueue: Promise<void> = Promise.resolve();

/** The git directory the last reading found, and the folder it was for; handed back to spare asking. */
let gitDirOf: { cwd: string; dir: string } | undefined;

/** The readings the host has refused, so one failure is one line in the debug log, not a stream. */
const refused = new Set<string>();

/** One reading, and whether the host answered: a refusal keeps what was known and is not a value. */
async function ask<T>(
  $: EngineInterface,
  what: string,
  read: () => Promise<T>,
  kept: T,
): Promise<{ value: T; read: boolean }> {
  try {
    const value = await read();
    refused.delete(what);
    return { value, read: true };
  } catch (error) {
    // A reading the host will not answer is not a reading of nothing: keep the last one and try
    // again later. The debug log says which, once, since a row that is wrong is hard to tell from a
    // hook the engine refused.
    if (!refused.has(what)) {
      refused.add(what);
      $.ui.log(`footer: ${what} refused: ${String(error)}`, { to: "debug" });
    }
    return { value: kept, read: false };
  }
}

/** The context window's share and its window, from either of the host's two readings of them. */
const contextOf = (context: {
  percent?: number;
  window: number;
}): HostSnapshot["context"] | undefined => {
  if (context.percent === undefined)
    return context.window > 0 ? { window: context.window } : undefined;
  return { percent: context.percent, window: context.window };
};

/** The engine's permission mode: the literals are what `claude plugin validate` lists. */
const ENGINE_MODE = { plugin: "engine", key: "mode" } as const;

/**
 * What the plugins that publish a notice say now (`@agents/status/notice.ts`). Read while a site
 * draws, each read draws that site again when its plugin writes another. One entry per plugin,
 * spelled out: `claude plugin validate` lists what a mod reads by its literals, which `types.d.ts`
 * declares.
 */
async function readNotices($: EngineInterface): Promise<Notices> {
  const [docfix, spellfix, notes] = await Promise.all([
    $.state.get({ plugin: "docfix", key: "footer" }),
    $.state.get({ plugin: "spellfix", key: "footer" }),
    $.state.get({ plugin: "notes", key: "footer" }),
  ]);
  return { docfix: docfix.value, spellfix: spellfix.value, notes: notes.value };
}

/** The cells the row has in the window an event measured. */
const rowColumns = (viewport: { columns: number } | undefined): number =>
  Math.max(20, (viewport?.columns ?? 120) - INDENT);

/** Whether the prompt cache has lapsed; undefined (not false) before the first response. */
const cacheCold = (cache: { isWarm: boolean } | undefined): boolean | undefined =>
  cache === undefined ? undefined : !cache.isWarm;

/**
 * The model, the checkout and the person's home: what the row needs before it says anything it
 * would have to take back. `seed` is the session's own directory, which the `session.start` event
 * carries and the call answers, so the first frame after startup has a checkout to draw.
 */
async function loadEssentials($: EngineInterface, seed?: string): Promise<void> {
  if (seed !== undefined && seed !== "" && host.cwd === "")
    updateHost((prev) => ({ ...prev, cwd: seed }));
  const [model, cwd, home] = await Promise.all([
    ask($, "session.model", () => $.session.model(), host.model),
    ask($, "session.cwd", () => $.session.cwd(), host.cwd),
    ask($, "env.get(HOME)", () => $.env.get("HOME").then((value) => value ?? host.home), host.home),
  ]);
  updateHost((prev) => ({ ...prev, model: model.value, cwd: cwd.value, home: home.value }));
  // Both answered, even with a word the row leaves out: an empty model is the host's answer, and
  // only the poll asks again for it, once a poll rather than once a frame. A refusal is not an
  // answer, and the frame asks again after `RETRY_MS`.
  ready = model.read && cwd.read;
}

/**
 * The session's directory, asked again: EnterWorktree, ExitWorktree and `/cd` move it without a
 * `session.start`. A new checkout drops the old one's branch and pull request, so the row never
 * draws one checkout's branch beside another's path; the caller reads git again. Only from the
 * timer or a main-loop hook: in a subagent's hook the call answers the subagent's own directory.
 */
async function loadCwd($: EngineInterface): Promise<void> {
  const cwd = await ask($, "session.cwd", () => $.session.cwd(), host.cwd);
  if (!cwd.read || cwd.value === "" || cwd.value === host.cwd) return;
  updateHost((prev) => {
    const moved = withoutPr({ ...prev, cwd: cwd.value });
    delete moved.git;
    return moved;
  });
  prMemory = undefined;
}

/**
 * The checkout read again after the session may have moved, and the row redrawn if it did. It never
 * throws: the tool's own result is not the row's to hold up.
 */
async function followSession($: EngineInterface): Promise<void> {
  try {
    await redrawIfChanged($, async () => {
      await loadCwd($);
      await loadGit($);
    });
    sendWatch($, { kind: "git", ...gitReading() });
    void refreshPr($);
  } catch (error) {
    $.ui.log(`footer: following the session: ${String(error)}`, { to: "debug" });
  }
}

/**
 * The context window's share, what the session has spent, and the plan's windows, as `/cost` totals
 * them and the status line has them.
 */
async function loadReadings($: EngineInterface): Promise<void> {
  const usage = await ask($, "session.usage", () => $.session.usage(), undefined);
  if (!usage.read || usage.value === undefined) return;
  const value = usage.value;
  const context = contextOf(value.context);
  // Only the plan's own two windows: a gateway's spend limit is not one, and is not drawn.
  const limits = planWindows(value.rateLimits);
  updateHost((prev) => ({
    ...prev,
    context,
    ...(value.cost ? { costUsd: value.cost.usd } : {}),
    limits,
    cacheCold: cacheCold(value.promptCache),
  }));
}

/** The permission mode, which the engine owns and a mod only reads. */
async function loadMode($: EngineInterface): Promise<void> {
  const read = await ask($, "state(engine.mode)", () => $.state.get(ENGINE_MODE), undefined);
  if (read.read && typeof read.value?.value === "string")
    updateHost((prev) => ({ ...prev, mode: read.value!.value }));
}

/** The files under `.git`, as the engine reads them; one it refuses is a file that is not there. */
const engineFiles = ($: EngineInterface): GitFilesAsync => ({
  exists: (path) => $.fs.exists(path).catch(() => false),
  read: (path) => $.fs.read(path).catch(() => ""),
});

/**
 * The checkout's git state, as pi's footer polls it: branch, dirty mark, operation. A git that did
 * not answer leaves the last state; a folder that is no repository has none.
 */
async function loadGit($: EngineInterface): Promise<void> {
  if (!host.cwd) return;
  const cwd = host.cwd;
  const known = gitDirOf?.cwd === cwd ? gitDirOf.dir : undefined;
  const reading = await gatherGit(engineHost($).run, cwd, {
    files: engineFiles($),
    ...(known ? { gitDir: known } : {}),
  });
  gitDirOf = reading.kind === "repo" && reading.gitDir ? { cwd, dir: reading.gitDir } : undefined;
  if (reading.kind === "silent") return;
  if (reading.kind === "repo") updateHost((prev) => ({ ...prev, git: reading.state }));
  else
    updateHost((prev) => {
      const rest = { ...prev };
      delete rest.git;
      return rest;
    });
}

/**
 * The checkout as the watch reads it: its branch, and the commit its upstream holds once nothing is
 * ahead of it, which is what a push changes.
 */
function gitReading(): { branch: string | null; pushed: string | null } {
  const state = host.git;
  if (!state) return { branch: null, pushed: null };
  return { branch: state.detached ? null : state.branch, pushed: pushedCommit(state) };
}

/**
 * Hands the watch one event, from a hook or the clock tick, never from a frame. `createChecksWatch`
 * (`lib/checks-watch.ts`) does what `stepWatch` answers in its order: the held child closed, the
 * old branch's checks forgotten, a child started, and the wait set for another try of one that
 * failed. What it leaves to this half (`watchStep`) is the pull request: a new branch's is not the
 * old one's, and a command's is looked up again.
 */
function sendWatch($: EngineInterface, event: WatchEvent): void {
  if (!host.cwd) return;
  watching($).feed(event, host.cwd);
}

/** The session's one watch, made at the first event: a reload starts afresh, as the engine ended the old child. */
function watching($: EngineInterface): ChecksWatch {
  watch ??= createChecksWatch({
    changed: () => void showChecks($),
    start: (argv, cwd) => engineChild($, argv, cwd),
    log: (message) => $.ui.log(`footer: ${message}`, { to: "debug" }),
    later: (ms, fn) => {
      const wait = $.clock.after(ms, fn);
      return () => wait.cancel();
    },
    onStep: (step, event) => watchStep($, step, event),
  });
  return watch;
}

/** What a step of the watch means for the pull request. */
function watchStep($: EngineInterface, step: WatchStep, event: WatchEvent): void {
  // A new branch's pull request is not the old one's; a command's lookup keeps the glyph meanwhile.
  if (step.view && event.kind === "git") {
    host = withoutPr(host);
    void $.ui.invalidate("ui.render");
  }
  // A branch's own lookup is made by `refreshPr` once the checkout is read; a command's is forced.
  if (step.view && event.kind === "command") void refreshPr($, true);
}

/** Puts the watch's checks in the row's readings, and asks for the frame when they differ. */
async function showChecks($: EngineInterface): Promise<void> {
  if (
    updateHost((prev) => (watch?.checks ? { ...prev, checks: watch.checks } : withoutChecks(prev)))
  )
    await $.ui.invalidate("ui.render");
}

/** The snapshot without one of its readings: absent, not undefined, so a comparison sees no change. */
const without = (snapshot: HostSnapshot, key: "checks" | "pr"): HostSnapshot => {
  const rest = { ...snapshot };
  delete rest[key];
  return rest;
};
const withoutChecks = (snapshot: HostSnapshot) => without(snapshot, "checks");
const withoutPr = (snapshot: HostSnapshot) => without(snapshot, "pr");

/**
 * The branch's pull request, for its glyph and for the checks page a press opens: one `gh pr view`
 * per branch, again when its upstream changes (a first push from another terminal), and after each
 * `gh pr` command (`force`). A `gh` that is missing or fails leaves the glyph as it was.
 */
function refreshPr($: EngineInterface, force = false): Promise<void> {
  prQueue = prQueue
    .then(async () => {
      const state = host.git;
      if (!state || !host.cwd) {
        prMemory = undefined;
        if (host.pr) {
          host = withoutPr(host);
          await $.ui.invalidate("ui.render");
        }
        return;
      }
      const lookup = await lookupPr(engineHost($).run, host.cwd, state, prMemory, { force });
      // The branch may have moved, or the folder stopped being a repository, while gh answered.
      if (!lookupIsCurrent(lookup, host.git)) return;
      prMemory = lookup;
      if (JSON.stringify(lookup.pr ?? undefined) === JSON.stringify(host.pr)) return;
      host = lookup.pr ? { ...host, pr: lookup.pr } : withoutPr(host);
      await $.ui.invalidate("ui.render");
    })
    .catch((error: unknown) => {
      $.ui.log(`footer: gh pr view: ${String(error)}`, { to: "debug" });
    });
  return prQueue;
}

/**
 * A held child over the engine's process calls, in the shape `createChecksWatch` holds: its stdout
 * pieces to `data` listeners, a child that could not start or a read that failed to `error`, its
 * exit to `close`, and `kill` to close it, also when it is still being opened. Only stdout is
 * read; the engine keeps stderr apart.
 */
function engineChild($: EngineInterface, argv: readonly string[], cwd: string): Held {
  const data: ((chunk: unknown) => void)[] = [];
  const errors: ((error: Error) => void)[] = [];
  const closes: (() => void)[] = [];
  let killed = false;
  let token: Child | undefined;
  const fail = (error: unknown) => {
    // A read the close cut short is the watch moving on, not `gh` refusing.
    if (!killed)
      errors.forEach((fn) => fn(error instanceof Error ? error : new Error(String(error))));
  };
  const pump = async (held: Child) => {
    for (;;) {
      const piece = await $.process.read({ token: held });
      if (killed) return;
      if ("exit" in piece) return closes.forEach((fn) => fn());
      if (piece.stream === "stdout" && "text" in piece) data.forEach((fn) => fn(piece.text));
    }
  };
  // Settled once the child is open, or could not be: what a close waits for.
  const opened = (async () => {
    // The child the watch closed for this one is closed first.
    await closing;
    if (killed) return;
    try {
      token = (await $.process.open({ argv: [...argv], cwd })).token;
    } catch (error) {
      fail(error);
    }
  })();
  void opened.then(() => (token && !killed ? pump(token).catch(fail) : undefined));
  return {
    stdout: { on: (_event, listener) => void data.push(listener) },
    stderr: { resume: () => undefined },
    on: ((event: "error" | "close", listener: never) => {
      if (event === "error") errors.push(listener);
      else closes.push(listener);
    }) as Held["on"],
    kill: () => {
      killed = true;
      // The close waits for a child still being opened, and the next child's open waits for it.
      closing = Promise.all([
        closing,
        opened.then(() => (token ? $.process.close({ token }).catch(() => undefined) : undefined)),
      ]).then(() => undefined);
    },
  };
}

/**
 * Opens what the checks' mark points at — the first failing check, else the pull request's checks
 * page — with the one detached opener `@agents/launch` builds, so the mod never waits on a browser
 * and no second program runs after one fails. The address is one argument and no shell is used.
 * Only an address `checksAddress` passes (`https:`, plain printable ASCII) is ever handed over.
 */
function openChecks($: EngineInterface): void {
  const url = checksAddress(host.checks, host.pr);
  if (!url) return;
  void (async () => {
    try {
      const platform = await engineHost($).platform();
      // A platform that could not be asked opens nothing now; the next press asks again.
      if (!platform) throw new Error("the platform could not be asked");
      const argv = opener(url, platform === "mac" ? "darwin" : "linux");
      if (argv) await $.process.run(argv, { timeoutMs: 5000 });
    } catch (error) {
      $.ui.log(`footer: could not open ${url}: ${String(error)}`, { to: "debug" });
    }
  })();
}

/**
 * What the row is drawn from, asked for once and shared: a session's first frame comes before
 * `session.start` has read anything (probed on 2.1.335, see the header), so the drawing asks too, and waits
 * for the answer it asked for — a few mods API calls, which the engine does not count against a
 * hook's time. Every frame after the first draws from what is kept.
 *
 * This never runs git: a frame cannot start a process, so the checkout's branch is left to
 * `session.start`, the timer and the turns. A refused reading is asked for again, but not more
 * often than once `RETRY_MS`.
 */
async function ensureHost(
  $: EngineInterface,
  opts: { seed?: string; force?: boolean } = {},
): Promise<void> {
  if (ready && !opts.force) return;
  if (loading) return loading;
  if (!opts.force) {
    const now = await $.clock.now().catch(() => undefined);
    if (now !== undefined && askedAt !== undefined && now - askedAt < RETRY_MS) return;
    if (now !== undefined) askedAt = now;
  }
  loading = loadEssentials($, opts.seed).finally(() => {
    loading = undefined;
  });
  return loading;
}

/** Runs one reading, and asks for the frame again when what the row says has changed. */
async function redrawIfChanged($: EngineInterface, load: () => Promise<void>): Promise<void> {
  const before = JSON.stringify(host);
  await load();
  if (JSON.stringify(host) !== before) await $.ui.invalidate("ui.render");
}

/**
 * One poll of everything that moves without a turn: the readings, the checkout, and a retry. An
 * empty answer for the model or the checkout is asked for again from here: a host can answer
 * before it knows either, and a row that kept the first empty word would say nothing until a turn.
 * The directory is asked every poll, and before git, which reads in it.
 */
async function refresh($: EngineInterface): Promise<void> {
  const missing = !ready || host.model === "" || host.cwd === "";
  await (missing ? loadEssentials($) : loadCwd($));
  await Promise.all([loadReadings($), loadGit($), loadMode($)]);
  sendWatch($, { kind: "git", ...gitReading() });
  void refreshPr($);
}

/**
 * The machine's own words, from the file `$CLAUDE_FOOTER_CONFIG` names. Read once a
 * session and never in a frame; a document that does not parse costs the word it configures, and
 * the debug log says what was refused.
 */
async function loadPlan($: EngineInterface): Promise<void> {
  // The variable is spelled out here: the engine lists what a mod reads by the literal it is given.
  const file = await $.env
    .get("CLAUDE_FOOTER_CONFIG")
    .then((value) => (value ? value : undefined))
    .catch(() => undefined);
  if (!file) return;
  const text = await $.fs.read(file, { length: PLAN_MAX_BYTES }).catch((error: unknown) => {
    $.ui.log(`footer: cannot read ${file}: ${String(error)}`, { to: "debug" });
    return undefined;
  });
  if (text === undefined) return;
  const read = readPlanConfig(text);
  plan = read.config;
  for (const problem of read.problems)
    $.ui.log(`footer: ${file} ${problem.where || "document"}: ${problem.problem}`, {
      to: "debug",
    });
}

/**
 * Forgets what belonged to the conversation that just ended. `/clear`, `/resume` and `/branch` end
 * one and start another without a `session.start`, and only a turn reports the effort it asks for,
 * so a level kept here would be the last conversation's until the new one sends its first request.
 * The checkout and the model are the process's, not the conversation's, and stay — but the host is
 * asked for them again, since a resumed conversation can be another checkout. The plan is the
 * account's and stays too.
 */
async function forgetConversation($: EngineInterface): Promise<void> {
  host = {
    model: host.model,
    cwd: host.cwd,
    home: host.home,
    ...(host.git ? { git: host.git } : {}),
    // The checks and the pull request are the branch's, not the conversation's: the watch runs on
    // across a `/clear`.
    ...(host.checks ? { checks: host.checks } : {}),
    ...(host.pr ? { pr: host.pr } : {}),
    ...(host.mode === undefined ? {} : { mode: host.mode }),
    ...(host.limits ? { limits: host.limits } : {}),
  };
  ready = false;
  await $.ui.invalidate("ui.render");
}

/**
 * Runs one canonical command, as pi's controls invoke the plugin that owns the experience.
 *
 * Not awaited: a picker stays open until the person answers it, which is past the press's own
 * budget, and `$.command.run` resolves when the command finishes. The engine keeps the prompt's
 * draft across both a picker and a pane (measured), so nothing is saved or put back around it.
 */
function runCanonical($: EngineInterface, hit: string): void {
  if (hit === HIT_CHECKS) return openChecks($);
  const command = COMMAND_OF[hit];
  if (!command) return;
  void $.command.run({ command }).catch((error: unknown) => {
    $.ui.log(`footer: /${command} refused: ${String(error)}`, { to: "debug" });
  });
}

export const register: Register = (on) => {
  // The conversation is gone: nothing it reported is the next one's. The engine sends no
  // `session.start` for what follows, so this is where the effort and the readings are dropped.
  on("session.end", async ($, e, next) => {
    await forgetConversation($);
    return next(e);
  });

  on("session.start", async ($, e, next) => {
    await loadPlan($);
    await ensureHost($, { seed: e.cwd, force: true });
    await Promise.all([loadReadings($), loadGit($), loadMode($)]);
    sendWatch($, { kind: "git", ...gitReading() });
    void refreshPr($);
    // The row the engine has already drawn may be the one from before this hook ran: ask for it
    // again, so the model and the checkout reach the screen now and not at the next turn.
    await $.ui.invalidate("ui.render");
    // A checkout moves without a turn (a branch switch, a commit in another terminal); pi's footer
    // polls git the same way, and the row is redrawn only when something it says has changed.
    timer?.cancel();
    // `CLAUDE_FOOTER_POLL_MS` slows the poll, so a test can tell a redraw the engine asked for
    // from one the timer made.
    const every = Number(await $.env.get("CLAUDE_FOOTER_POLL_MS").catch(() => undefined));
    timer = $.clock.every(every > 0 ? every : POLL_MS, () => redrawIfChanged($, () => refresh($)));
    return next(e);
  });

  on("turn.start", async ($, e, next) => {
    await redrawIfChanged($, () => loadReadings($));
    return next(e);
  });

  // The only report of the effort a request asks for, and of the model the engine resolved for it:
  // read as the request goes out, and the row redrawn once it has landed. A subagent's request
  // (`e.agentId` set) runs on its own model and effort, which are not the session's: it passes by.
  on("turn.step", async function* ($, e, next) {
    if (e.agentId) return yield* next(e);
    const model = e.model;
    const effort = e.effort;
    const result = yield* next(e);
    host = {
      ...host,
      ...(model ? { model } : {}),
      ...(typeof effort === "string" && effort ? { effort } : {}),
    };
    ready = true;
    await loadReadings($);
    await $.ui.invalidate("ui.render");
    return result;
  });

  // A push or a `gh pr` command the agent ran can make new checks, or a pull request where there
  // was none: the watch starts again from the checkout as the command left it.
  on("tool.call", { tool: "Bash" }, async ($, e, next) => {
    const result = await next(e);
    if (typeof e.command === "string" && PR_COMMAND.test(e.command)) {
      await loadGit($);
      sendWatch($, { kind: "command", ...gitReading() });
    }
    return result;
  });

  // The session moved to a worktree or back: the row follows now, not at the next poll.
  on("tool.call", { tool: "EnterWorktree" }, async ($, e, next) => {
    const result = await next(e);
    if (!e.agentId) await followSession($);
    return result;
  });
  on("tool.call", { tool: "ExitWorktree" }, async ($, e, next) => {
    const result = await next(e);
    if (!e.agentId) await followSession($);
    return result;
  });

  on("turn.complete", async ($, e, next) => {
    await Promise.all([loadReadings($), loadGit($)]);
    await $.ui.invalidate("ui.render");
    return next(e);
  });

  // The host's own measurement, pushed rather than polled: it fires after each turn and when a plan
  // window moves a point, and its figures are the ones `$.session.usage()` answers without a call.
  on("session.measure", async ($, e, next) => {
    if (
      updateHost((prev) => ({
        ...prev,
        context: contextOf(e.context),
        ...(e.cost ? { costUsd: e.cost.usd } : {}),
        limits: planWindows(e.rateLimits),
        cacheCold: cacheCold(e.promptCache),
      }))
    )
      await $.ui.invalidate("ui.render");
    return next(e);
  });

  // The permission mode changes with shift+tab, a plan's approval or `/permissions`, none of them a
  // turn: the engine tells the mod once the change has landed.
  on("state.set", { plugin: "engine", key: "mode" }, async ($, e, next) => {
    const changed = typeof e.value === "string" && e.value !== host.mode;
    if (typeof e.value === "string") host = { ...host, mode: e.value };
    // The engine's write goes first; a row that cannot be redrawn is not worth holding it.
    const written = await next(e);
    if (changed) {
      try {
        await $.ui.invalidate("ui.render");
      } catch {
        // The row is redrawn by the next event.
      }
    }
    return written;
  });

  // A model or effort chosen from Claude's own picker: the row's words are read again, not guessed.
  on("config.set", async ($, e, next) => {
    const written = await next(e);
    if (e.key === "model") await ensureHost($, { force: true });
    await $.ui.invalidate("ui.render");
    return written;
  });

  // A notice the row draws is not said twice: its plugin's own row above the prompt is left out,
  // and stands again on a frame too narrow for the notice. VS Code draws no `PromptHint`, so every
  // row stays there.
  on("ui.render", { component: "AbovePromptList", plugin: "*" }, async ($, e, next) => {
    if (e.surface === "vscode" || e.props.hasSurvey) return next(e);
    const notices = await readNotices($);
    const row = footerRow(host, rowColumns(e.viewport), plan, notices);
    return next(withoutRowsOf(e, drawnNotices(row, notices)));
  });

  on("ui.render", { component: "PromptHint" }, async ($, e, next) => {
    const els = $.ui.resolve(e);
    // This frame can be the session's first, drawn before `session.start` has run: what the row is
    // missing is asked for here, and the answer is what this frame draws. No git and no file read
    // happens in a frame.
    if (!ready) await ensureHost($);
    const columns = rowColumns(e.viewport);
    const row = footerRow(host, columns, plan, await readNotices($));
    // The engine's own drawing stays as it is (`next(e)`): its pills are live, and the interrupt
    // and permission words are its own. The footer's row takes the row under it.
    const theirs = await next(e);
    return stack(
      els,
      theirs,
      paintLines(els, [{ spans: row.spans }], {
        press: (hit) => runCanonical($, hit),
        width: columns,
      }),
    );
  });
};
