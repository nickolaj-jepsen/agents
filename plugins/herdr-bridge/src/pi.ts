import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ASK_TOOL } from "@agents/herdr/ask.ts";
import {
  AGENTS_STATE_EVENT,
  AGENTS_STATE_REQUEST_EVENT,
  createAgentTracker,
  parseSnapshot,
  type AgentsSnapshot,
} from "./lib/agents.ts";
import { createAskLabel } from "./lib/ask-label.ts";
import { createBridge, type Bridge } from "./lib/bridge.ts";
import { piChildren } from "./lib/children.ts";
import { createLabeler } from "./lib/labeler.ts";
import { createAgentContext } from "./pi/context.ts";
const exec = promisify(execFile);

/** How often a write that failed is tried again, and pi-agents asked for its state. */
const RETRY_MS = 5000;

export default function herdr(pi: ExtensionAPI) {
  let bridge: Bridge | undefined;
  let context: ReturnType<typeof createAgentContext> | undefined;
  let ask: ReturnType<typeof createAskLabel> | undefined;
  let snapshot: AgentsSnapshot | undefined;
  let sessionId: string | undefined;
  let unsubscribe: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const request = () => pi.events.emit(AGENTS_STATE_REQUEST_EVENT, { protocol: 1 });
  const publish = () =>
    bridge?.children(piChildren(snapshot, (id, name) => context?.get(id, name) ?? {}));

  pi.on("session_start", async (_event, ctx) => {
    const terminal = process.env.HC_TERMINAL_ID;
    // HC_TERMINAL_ID is the gate, not a wrapper-only opt-in. /reload should
    // work in an existing Herdr terminal whose environment predates the switch.
    if (!terminal || ctx.mode !== "tui") return;
    const hc = process.env.HERDR_HC || process.env.PI_HERDR_HC || "hc";
    // Availability is local: don't keep trying when an SSH or container
    // inherited the marker but has no core client installed.
    try {
      await exec(hc, ["--version"], { timeout: 5000 });
    } catch {
      ctx.ui.notify(
        "Herdr bridge disabled: hc is unavailable. Install it, then /reload.",
        "warning",
      );
      return;
    }
    let warned = false;
    const labeler = createLabeler({
      terminal,
      run: (args) => exec(hc, args, { timeout: 5000, maxBuffer: 1048576 }),
      onError: () => {
        if (warned) return;
        warned = true;
        ctx.ui.notify(
          "Herdr is not answering; pi carries on, and the sidebar catches up when it is back (/herdr for status).",
          "warning",
        );
      },
    });
    sessionId = ctx.sessionManager.getSessionId();
    bridge = createBridge({ app: "pi", labeler });
    ask = createAskLabel({ labeler, tool: ASK_TOOL });
    // A pi that died mid-question, or another agent before it, left its labels on this terminal.
    void bridge.start(sessionId);
    context = createAgentContext(ctx.cwd);
    context.restore(ctx.sessionManager.getBranch());
    const tracker = createAgentTracker(() => sessionId);
    unsubscribe = pi.events.on(AGENTS_STATE_EVENT, (value) => {
      if (!tracker.accept(value)) return;
      snapshot = parseSnapshot(value);
      void publish();
    });
    request();
    timer = setInterval(() => {
      if (!bridge?.status().lastError) return;
      void bridge.session(sessionId);
      request();
      void publish();
    }, RETRY_MS);
    timer.unref();
  });
  pi.on("session_tree", (_event, ctx) => {
    if (!bridge) return;
    context = createAgentContext(ctx.cwd);
    context.restore(ctx.sessionManager.getBranch());
    request();
    void publish();
  });
  pi.on("tool_execution_start", (event) => {
    ask?.start(event.toolCallId, event.toolName, event.args);
    context?.start(event.toolCallId, event.toolName, event.args);
  });
  pi.on("tool_execution_end", (event) => {
    ask?.end(event.toolCallId, event.toolName);
    context?.result(event.toolCallId, event.toolName, event.result);
    // A spawn's receipt says what its children were asked, on which model and where.
    if (event.toolName === "agent_spawn") void publish();
  });
  pi.registerCommand("herdr", {
    description: "Show what Herdr's sidebar is told; /herdr reconnect tells it again",
    handler: async (args, ctx) => {
      if (!bridge) {
        ctx.ui.notify(
          "The Herdr bridge needs an interactive pi session inside Herdr. After switching, restart pi once to pick up its new package path.",
          "info",
        );
        return;
      }
      if (args.trim() === "reconnect") {
        await bridge.session(sessionId);
        request();
        await publish();
      }
      const status = bridge.status();
      const n = status.children;
      ctx.ui.notify(
        `Herdr: ${n} ${n === 1 ? "subagent" : "subagents"} in the sidebar.${status.lastError ? " Herdr is not answering; retrying every few seconds." : " Connected."}`,
        status.lastError ? "warning" : "info",
      );
    },
  });
  pi.on("session_shutdown", async () => {
    if (timer) clearInterval(timer);
    timer = undefined;
    unsubscribe?.();
    unsubscribe = undefined;
    const old = bridge;
    bridge = undefined;
    ask = undefined;
    context = undefined;
    snapshot = undefined;
    await old?.end();
  });
}
