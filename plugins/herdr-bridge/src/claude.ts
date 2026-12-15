/**
 * The Claude Code mod of herdr-bridge: when Claude Code runs in a Herdr terminal, it tells Herdr
 * what Herdr cannot see on the screen, as labels on that terminal (`@agents/herdr/labels.ts`):
 *
 * - the session in it, so the updates tool can find a session by its terminal;
 * - the question `AskUserQuestion` has open, which Herdr's sidebar can answer with one key;
 * - the subagents and teammates, as rows under Claude's own in the sidebar.
 *
 * Its state, and what a permission prompt asks, Claude Code reports to the terminal itself.
 * What each label holds is `lib/`'s and `@agents/herdr`'s; this file says when.
 */
import type { EngineInterface, Register } from "claude-code";

import { createAskLabel } from "./lib/ask-label.ts";
import { createBridge, type Bridge } from "./lib/bridge.ts";
import { claudeChildren, type ClaudeAgent } from "./lib/children.ts";
import { createLabeler } from "./lib/labeler.ts";

const APP = "claude-code";
const QUESTION = "AskUserQuestion";
/** How often the subagents are read again while one of them works: their progress moves. */
const POLL_MS = 3000;

let bridge: Bridge | undefined;
let ask: ReturnType<typeof createAskLabel> | undefined;
let stopPoll: (() => void) | undefined;
let reading: Promise<void> | undefined;
/** Whether an agent started or stopped since the read under way listed them. */
let isStale = false;

/** Reads the agents again and replaces the label; polls while one of them works. */
function readChildren($: EngineInterface): Promise<void> {
  isStale = true;
  reading ??= (async () => {
    try {
      let children: ReturnType<typeof claudeChildren> = [];
      while (isStale) {
        isStale = false;
        children = claudeChildren((await $.agent.list()) as readonly ClaudeAgent[]);
        // The session may have ended while the agents were listed.
        if (!bridge) return;
        await bridge.children(children);
      }
      if (!bridge) return;
      const working = children.some((c) => c.state === "working");
      if (working && !stopPoll) {
        const timer = $.clock.every(POLL_MS, () => void readChildren($));
        stopPoll = () => timer.cancel();
      }
      if (!working && stopPoll) {
        stopPoll();
        stopPoll = undefined;
      }
    } catch (error) {
      $.ui.log(`herdr-bridge: subagents not read: ${String(error)}`, { to: "debug" });
    } finally {
      reading = undefined;
    }
  })();
  return reading;
}

/** Starts the bridge if this is a person's Claude Code in a Herdr terminal with `hc` to run. */
async function connect(
  $: EngineInterface,
  e: { surface: string | null; isInteractive: boolean },
): Promise<void> {
  if (bridge || !e.isInteractive || e.surface !== "terminal") return;
  const terminal = await $.env.get("HC_TERMINAL_ID");
  if (!terminal) return;
  const hc = (await $.env.get("HERDR_HC")) || "hc";
  // Over ssh or in a container the marker can be inherited where no client is installed.
  const probe = await $.process.run([hc, "--version"], { timeoutMs: 5000 }).catch(() => null);
  if (!probe || probe.exitCode !== 0) {
    $.ui.log("herdr-bridge: inside Herdr, but `hc` does not run; nothing is told", {
      to: "debug",
    });
    return;
  }
  const labeler = createLabeler({
    terminal,
    run: async (args) => {
      const result = await $.process.run([hc, ...args], { timeoutMs: 5000 });
      if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `hc: ${result.exitCode}`);
    },
    onError: (error) => $.ui.log(`herdr-bridge: ${String(error)}`, { to: "debug" }),
  });
  bridge = createBridge({ app: APP, labeler });
  ask = createAskLabel({ labeler, tool: QUESTION });
  // Whatever an earlier agent in this terminal left goes, before anything is said.
  await bridge.start(await $.session.id().catch(() => null));
}

async function disconnect(): Promise<void> {
  stopPoll?.();
  stopPoll = undefined;
  const old = bridge;
  bridge = undefined;
  ask = undefined;
  await old?.end();
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    const started = await next(e);
    await connect($, e).catch((error: unknown) =>
      $.ui.log(`herdr-bridge: not started: ${String(error)}`, { to: "debug" }),
    );
    return started;
  });

  // The one event that names the session at once: at the start, and after `/clear`, `/resume` and
  // `/branch`, where `$.session.id()` still answers the session before for a while.
  on("classic.SessionStart", async (_$, e, next) => {
    const result = await next(e);
    await bridge?.session(e.session_id);
    return result;
  });

  on("session.end", async (_$, e, next) => {
    // `/clear` and `/resume` end the conversation and not the process: no `session.start` follows,
    // only the `classic.SessionStart` that names the next session, so the bridge stays.
    if (e.reason === "clear" || e.reason === "resume") await bridge?.end();
    else await disconnect();
    return next(e);
  });

  // The question's dialog is the call's permission ask: it is open from here until `next` returns.
  on("tool.call", { tool: QUESTION }, async (_$, e, next) => {
    await ask?.start(e.tool_use_id, e.tool, e);
    try {
      return await next(e);
    } finally {
      await ask?.end(e.tool_use_id, e.tool);
    }
  });

  on("classic.SubagentStart", async ($, e, next) => {
    const result = await next(e);
    void readChildren($);
    return result;
  });
  on("classic.SubagentStop", async ($, e, next) => {
    const result = await next(e);
    void readChildren($);
    return result;
  });
  on("turn.start", async ($, e, next) => {
    void readChildren($);
    return next(e);
  });
  on("turn.complete", async ($, e, next) => {
    const result = await next(e);
    void readChildren($);
    return result;
  });
};
