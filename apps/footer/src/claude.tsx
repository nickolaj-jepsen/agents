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
 * provider, the speed, the cache and pull request the pi footer draws have no part here: nothing is
 * invented to fill the row.
 */
import type { EngineInterface, Register } from "claude-code";
import { paintLines, stack } from "@agents/kit-core/paint/claude.tsx";
import {
  footerRow,
  HIT_EFFORT,
  HIT_GIT,
  HIT_MODEL,
  HIT_OPEN,
  type HostSnapshot,
} from "./lib/row.ts";

/** Cells the engine keeps at each end of the prompt's rows: measured, two a side. */
const INDENT = 4;
/** How often the row's own readings are read again, in milliseconds: a branch moves without a turn. */
const POLL_MS = 2000;

/** The command each control runs, by the part id the layout carries: pi's own map, Claude's names. */
const COMMAND_OF: Record<string, string> = {
  [HIT_MODEL]: "model",
  [HIT_EFFORT]: "effort",
  [HIT_OPEN]: "open",
  [HIT_GIT]: "git",
};

let host: HostSnapshot = { model: "", cwd: "", home: "" };
let timer: { cancel(): void } | undefined;

/** The model and the home do not change with a turn; the readings do. */
async function loadHost($: EngineInterface): Promise<void> {
  host = {
    ...host,
    model: await $.session.model().catch(() => host.model),
    cwd: await $.session.cwd().catch(() => host.cwd),
    home: (await $.env.get("HOME").catch(() => undefined)) ?? host.home,
  };
}

/** The context window's share and what the session has spent, as `/cost` totals them. */
async function loadReadings($: EngineInterface): Promise<void> {
  const usage = await $.session.usage().catch(() => undefined);
  if (!usage) return;
  host = {
    ...host,
    ...(usage.context.percent === undefined
      ? { context: usage.context.window > 0 ? { window: usage.context.window } : undefined }
      : { context: { percent: usage.context.percent, window: usage.context.window } }),
    ...(usage.cost ? { costUsd: usage.cost.usd } : {}),
  };
}

/** The checkout's git state, as pi's footer polls it: branch, dirty mark, operation. */
async function loadGit($: EngineInterface): Promise<void> {
  if (!host.cwd) return;
  const ran = await $.process
    .run(["git", "status", "--porcelain=v2", "--branch"])
    .catch(() => undefined);
  host = { ...host, gitOutput: ran && ran.exitCode === 0 ? ran.stdout : undefined };
}

/** Everything the row says, read once. */
async function loadAll($: EngineInterface): Promise<void> {
  await loadHost($);
  await Promise.all([loadReadings($), loadGit($)]);
}

/**
 * Forgets what belonged to the conversation that just ended. `/clear`, `/resume` and `/branch` end
 * one and start another without a `session.start`, and only a turn reports the effort it asks for,
 * so a level kept here would be the last conversation's until the new one sends its first request.
 * The checkout and the model are the process's, not the conversation's, and stay.
 */
async function forgetConversation($: EngineInterface): Promise<void> {
  host = { model: host.model, cwd: host.cwd, home: host.home, gitOutput: host.gitOutput };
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
    await loadAll($);
    // A checkout moves without a turn (a branch switch, a commit in another terminal); pi's footer
    // polls git the same way, and the row is redrawn only when something it says has changed.
    timer?.cancel();
    timer = $.clock.every(POLL_MS, async () => {
      const before = JSON.stringify(host);
      await Promise.all([loadReadings($), loadGit($)]);
      if (JSON.stringify(host) !== before) await $.ui.invalidate("ui.render");
    });
    return next(e);
  });

  on("turn.start", async ($, e, next) => {
    await loadReadings($);
    return next(e);
  });

  // The only report of the effort a request asks for, and of the model the engine resolved for it:
  // read as the request goes out, and the row redrawn once it has landed.
  on("turn.step", async function* ($, e, next) {
    const model = e.model;
    const effort = e.effort;
    const result = yield* next(e);
    host = {
      ...host,
      ...(model ? { model } : {}),
      ...(typeof effort === "string" && effort ? { effort } : {}),
    };
    await loadReadings($);
    await $.ui.invalidate("ui.render");
    return result;
  });

  on("turn.complete", async ($, e, next) => {
    await Promise.all([loadReadings($), loadGit($)]);
    await $.ui.invalidate("ui.render");
    return next(e);
  });

  // A model or effort chosen from Claude's own picker: the row's words are read again, not guessed.
  on("config.set", async ($, e, next) => {
    const written = await next(e);
    if (e.key === "model") await loadHost($);
    await $.ui.invalidate("ui.render");
    return written;
  });

  on("ui.render", { component: "PromptHint" }, async ($, e, next) => {
    const els = $.ui.resolve(e);
    const columns = Math.max(20, (e.viewport?.columns ?? 120) - INDENT);
    const row = footerRow(host, columns);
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
