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
 * A machine may add words of its own through the file `$CLAUDE_FOOTER_CONFIG` names — the same
 * document Claude's native status line reads (`@agents/status/plan.ts`): the profile a session is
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
import { opener } from "@agents/launch/apps.ts";
import { paintLines, stack } from "@agents/kit-core/paint/claude.tsx";
import { parseChecks, parsePrView, parseStatus, pushedCommit } from "@agents/status/git.ts";
import { NEUTRAL_PLAN, readPlanConfig, type PlanConfig } from "@agents/status/plan.ts";
import {
  checksAddress,
  PR_COMMAND,
  stepWatch,
  WATCH_IDLE,
  type WatchEvent,
  type WatchState,
} from "./lib/ci.ts";
import { PLAN_MAX_BYTES, planWindows } from "./lib/plan.ts";
import {
  footerRow,
  HIT_CHECKS,
  HIT_EFFORT,
  HIT_GIT,
  HIT_MODEL,
  HIT_OPEN,
  type HostSnapshot,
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

/**
 * How much of the watch's output is kept, in characters: `--watch` prints the whole table again on
 * each interval, so the newest tables say everything and the oldest can go.
 */
const WATCH_KEEP = 64 * 1024;

/** The command each control runs, by the part id the layout carries: pi's own map, Claude's names. */
const COMMAND_OF: Record<string, string> = {
  [HIT_MODEL]: "model",
  [HIT_EFFORT]: "effort",
  [HIT_OPEN]: "open",
  [HIT_GIT]: "git",
};

/** What the row says. The model and the home do not change with a turn; the readings do. */
let host: HostSnapshot = { model: "", cwd: "", home: "" };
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
/**
 * The session's one `gh pr checks --watch`: the watch's state (`lib/ci.ts`) and the token of the
 * child held for it, kept here so a later hook can close it. A reload starts from `WATCH_IDLE`, and
 * the engine has ended the old child with the old module.
 */
let watch: { state: WatchState; token?: Child } = { state: WATCH_IDLE };
/** The watch's events, one at a time, so a child is closed before the next one is started. */
let watchQueue: Promise<void> = Promise.resolve();
/** The wait before a failed watch is tried again, when one is pending (`WatchStep.retryMs`). */
let retryTimer: { cancel(): void } | undefined;
/** Bumped per pull request lookup, so only the latest one's answer is kept. */
let prLookup = 0;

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

/** Whether the prompt cache has lapsed; undefined (not false) before the first response. */
const cacheCold = (cache: { isWarm: boolean } | undefined): boolean | undefined =>
  cache === undefined ? undefined : !cache.isWarm;

/**
 * The model, the checkout and the person's home: what the row needs before it says anything it
 * would have to take back. `seed` is the session's own directory, which the `session.start` event
 * carries and the call answers, so the first frame after startup has a checkout to draw.
 */
async function loadEssentials($: EngineInterface, seed?: string): Promise<void> {
  if (seed !== undefined && seed !== "" && host.cwd === "") host = { ...host, cwd: seed };
  const [model, cwd, home] = await Promise.all([
    ask($, "session.model", () => $.session.model(), host.model),
    ask($, "session.cwd", () => $.session.cwd(), host.cwd),
    ask($, "env.get(HOME)", () => $.env.get("HOME").then((value) => value ?? host.home), host.home),
  ]);
  host = { ...host, model: model.value, cwd: cwd.value, home: home.value };
  // Both answered, even with a word the row leaves out: an empty model is the host's answer, and
  // only the poll asks again for it, once a poll rather than once a frame. A refusal is not an
  // answer, and the frame asks again after `RETRY_MS`.
  ready = model.read && cwd.read;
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
  host = {
    ...host,
    context,
    ...(value.cost ? { costUsd: value.cost.usd } : {}),
    limits,
    cacheCold: cacheCold(value.promptCache),
  };
}

/** The permission mode, which the engine owns and a mod only reads. */
async function loadMode($: EngineInterface): Promise<void> {
  const read = await ask($, "state(engine.mode)", () => $.state.get(ENGINE_MODE), undefined);
  if (read.read && typeof read.value?.value === "string")
    host = { ...host, mode: read.value.value };
}

/** The checkout's git state, as pi's footer polls it: branch, dirty mark, operation. */
async function loadGit($: EngineInterface): Promise<void> {
  if (!host.cwd) return;
  const ran = await $.process
    .run(["git", "status", "--porcelain=v2", "--branch"])
    .catch(() => undefined);
  host = { ...host, gitOutput: ran && ran.exitCode === 0 ? ran.stdout : undefined };
}

/**
 * The checkout as the watch reads it: its branch, and the commit its upstream holds once nothing is
 * ahead of it, which is what a push changes.
 */
function gitReading(): { branch: string | null; pushed: string | null } {
  if (host.gitOutput === undefined) return { branch: null, pushed: null };
  const state = parseStatus(host.gitOutput);
  return { branch: state.detached ? null : state.branch, pushed: pushedCommit(state) };
}

/**
 * Hands the watch one event, after those before it: from a hook or the clock tick, never from a
 * frame. What `stepWatch` answers is done in its order — the held child closed first, the old
 * branch's mark and pull request forgotten, the pull request looked up, a child started, and the
 * wait set for another try of one that failed.
 */
function feedWatch($: EngineInterface, event: WatchEvent): Promise<void> {
  watchQueue = watchQueue
    .then(() => applyWatch($, event))
    .catch((error: unknown) => {
      $.ui.log(`footer: checks watch: ${String(error)}`, { to: "debug" });
    });
  return watchQueue;
}

async function applyWatch($: EngineInterface, event: WatchEvent): Promise<void> {
  if (!host.cwd) return;
  const step = stepWatch(watch.state, event);
  const held = watch.token;
  watch = {
    state: step.state,
    ...(held && step.state.running && !step.start ? { token: held } : {}),
  };
  if (step.close && held) await $.process.close({ token: held }).catch(() => undefined);
  if (step.close || step.start) {
    retryTimer?.cancel();
    retryTimer = undefined;
  }
  const before = JSON.stringify(host);
  if (step.clear) host = withoutChecks(host);
  // A new branch's pull request is not the old one's; a command's lookup keeps the glyph meanwhile.
  if (step.view && event.kind === "git") host = withoutPr(host);
  if (step.view) void lookupPr($);
  if (step.start) await startChild($, step.state.generation, host.cwd);
  if (step.retryMs !== undefined) {
    const generation = step.state.generation;
    retryTimer = $.clock.after(step.retryMs, () => {
      retryTimer = undefined;
      void feedWatch($, { kind: "retry", generation });
    });
  }
  if (JSON.stringify(host) !== before) await $.ui.invalidate("ui.render");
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
 * per branch, and one after each `gh pr` command. No `gh`, no pull request or a failing `gh` is no
 * glyph and no error.
 */
async function lookupPr($: EngineInterface): Promise<void> {
  const lookup = ++prLookup;
  const ran = await $.process
    .run(["gh", "pr", "view", "--json", "url,number,state,isDraft"], { timeoutMs: 5000 })
    .catch(() => undefined);
  if (lookup !== prLookup) return;
  const pr = ran && ran.exitCode === 0 ? parsePrView(ran.stdout) : undefined;
  if (JSON.stringify(pr) === JSON.stringify(host.pr)) return;
  host = pr ? { ...host, pr } : withoutPr(host);
  await $.ui.invalidate("ui.render");
}

/**
 * Opens the watch's child for `generation`; one that cannot start is the watch failing (D7), and
 * not one GitHub was too slow for: no try follows.
 */
async function startChild($: EngineInterface, generation: number, cwd: string): Promise<void> {
  try {
    const { token } = await $.process.open({ argv: ["gh", "pr", "checks", "--watch"], cwd });
    watch = { ...watch, token };
    void readWatch($, token, generation);
  } catch (error) {
    $.ui.log(`footer: gh pr checks refused: ${String(error)}`, { to: "debug" });
    if (watch.state.generation === generation)
      watch = { state: { ...watch.state, running: false, retries: 0 } };
  }
}

/**
 * One child's life: each piece of its output joined to what came before, and the row redrawn when
 * the counts change. A piece that arrives after the watch moved on — the child was closed for a new
 * branch or a push — is dropped, and so is the end a close brings: neither is this watch's. Without
 * a pull request, or when `gh` fails, it prints no check and the row draws no mark.
 */
async function readWatch($: EngineInterface, token: Child, generation: number): Promise<void> {
  const current = () => watch.state.generation === generation;
  let text = "";
  let printed = false;
  try {
    for (;;) {
      const piece = await $.process.read({ token });
      if (!current()) return;
      if ("exit" in piece) {
        void feedWatch($, { kind: printed ? "exited" : "failed", generation });
        return;
      }
      if (piece.stream !== "stdout" || !("text" in piece)) continue;
      text += piece.text;
      if (text.length > WATCH_KEEP) {
        const cut = text.indexOf("\n", text.length - WATCH_KEEP);
        text = cut < 0 ? "" : text.slice(cut + 1);
      }
      // A piece is not a line: only what ends in a newline is read, so a check cut in two is not
      // counted with half its address.
      const checks = parseChecks(text.slice(0, text.lastIndexOf("\n") + 1));
      if (checks.total === 0) continue;
      printed = true;
      if (JSON.stringify(checks) === JSON.stringify(host.checks)) continue;
      host = { ...host, checks };
      await $.ui.invalidate("ui.render");
    }
  } catch (error) {
    // A read the close cut short is the watch moving on, not `gh` refusing.
    if (!current()) return;
    $.ui.log(`footer: gh pr checks refused: ${String(error)}`, { to: "debug" });
    void feedWatch($, { kind: "failed", generation });
  }
}

let platformAsked: Promise<string> | undefined;

/** `darwin` or `linux`, asked of the host once: a mod has no `process` of its own. A failed ask is asked again. */
function platformOf($: EngineInterface): Promise<string> {
  if (platformAsked) return platformAsked;
  const asked = $.process
    .run(["uname", "-s"], { timeoutMs: 2000 })
    .then((r): string => (r.stdout.trim() === "Darwin" ? "darwin" : "linux"));
  platformAsked = asked;
  asked.catch(() => {
    if (platformAsked === asked) platformAsked = undefined;
  });
  return asked;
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
      const argv = opener(url, await platformOf($));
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
 */
async function refresh($: EngineInterface): Promise<void> {
  const missing = !ready || host.model === "" || host.cwd === "";
  await Promise.all([
    missing ? loadEssentials($) : undefined,
    loadReadings($),
    loadGit($),
    loadMode($),
  ]);
  await feedWatch($, { kind: "git", ...gitReading() });
}

/**
 * The machine's own words, from the file `$CLAUDE_FOOTER_CONFIG` names: the document Claude's
 * native status line reads, so one file on a machine says the same thing to both rows. Read once a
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
    gitOutput: host.gitOutput,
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
    await feedWatch($, { kind: "git", ...gitReading() });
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
      await feedWatch($, { kind: "command", ...gitReading() });
    }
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
    const before = JSON.stringify(host);
    host = {
      ...host,
      context: contextOf(e.context),
      ...(e.cost ? { costUsd: e.cost.usd } : {}),
      limits: planWindows(e.rateLimits),
      cacheCold: cacheCold(e.promptCache),
    };
    if (JSON.stringify(host) !== before) await $.ui.invalidate("ui.render");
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

  on("ui.render", { component: "PromptHint" }, async ($, e, next) => {
    const els = $.ui.resolve(e);
    // This frame can be the session's first, drawn before `session.start` has run: what the row is
    // missing is asked for here, and the answer is what this frame draws. No git and no file read
    // happens in a frame.
    if (!ready) await ensureHost($);
    const columns = Math.max(20, (e.viewport?.columns ?? 120) - INDENT);
    const row = footerRow(host, columns, plan);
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
