/**
 * Antigravity lifecycle hook for `herdr-bridge`.
 * Updates `agents.session`, `agents.ask`, and `agents.children` on `HC_TERMINAL_ID`.
 * Always fails open and prints `{}` on stdout.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { hookCwd } from "@agents/agy/hooks-core.ts";
import {
  listChildConversations,
  readHookStdin,
  readScratchJson,
  runHook,
  writeHookStdout,
  writeScratchJson,
} from "@agents/agy/stdio.ts";
import { askValue } from "@agents/herdr/ask.ts";
import { childrenValue } from "@agents/herdr/children.ts";
import {
  ANTIGRAVITY_APP,
  ASK,
  CHILDREN,
  labelArg,
  LEGACY_ASK,
  SESSION,
} from "@agents/herdr/labels.ts";
import { sessionValue } from "@agents/herdr/session.ts";
import {
  agyChildrenFromConversations,
  agyChildrenFromTracked,
  trackAgyToolEvent,
  type TrackedAgyChild,
} from "../lib/agy-children.ts";

const exec = promisify(execFile);
const HC_TIMEOUT_MS = 2000;

async function setLabels(
  hc: string,
  terminal: string,
  values: Record<string, string>,
): Promise<void> {
  const args = ["label", terminal, ...Object.entries(values).map(([k, v]) => labelArg(k, v))];
  await exec(hc, args, { timeout: HC_TIMEOUT_MS }).catch(() => undefined);
}

const STATE_FILE = ".herdr-children.json";

const readTracked = (artifactDir: string | undefined): TrackedAgyChild[] => {
  const parsed = readScratchJson<unknown>(artifactDir, STATE_FILE);
  return Array.isArray(parsed) ? (parsed as TrackedAgyChild[]) : [];
};

async function publishChildren(
  hc: string,
  terminal: string,
  conversationId: string,
  artifactDir: string | undefined,
  fallback?: readonly TrackedAgyChild[],
): Promise<void> {
  const live = await listChildConversations(process.env, conversationId);
  if (live !== null) {
    await setLabels(hc, terminal, {
      [CHILDREN]: childrenValue(ANTIGRAVITY_APP, agyChildrenFromConversations(live)),
    });
    return;
  }
  const tracked = fallback ?? readTracked(artifactDir);
  await setLabels(hc, terminal, {
    [CHILDREN]: childrenValue(ANTIGRAVITY_APP, agyChildrenFromTracked(tracked)),
  });
}

async function main(): Promise<void> {
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal) return writeHookStdout({});
  const input = await readHookStdin();
  if (!input) return writeHookStdout({});
  const hc = process.env.HERDR_HC || "hc";
  const event = input.hookEventName ?? "";
  const conversationId = input.conversationId ?? "";
  const toolName = input.toolCall?.name ?? "";
  const toolArgs = input.toolCall?.args ?? {};
  const artifactDir = input.artifactDirectoryPath;

  if (event === "SessionStart") {
    await setLabels(hc, terminal, {
      [ASK]: "",
      [LEGACY_ASK]: "",
      [CHILDREN]: "",
      [SESSION]: sessionValue(ANTIGRAVITY_APP, conversationId),
    });
    return writeHookStdout({});
  }

  if (event === "PreToolUse" && toolName === "ask_question") {
    const value = askValue(input.toolCall?.id || conversationId || "ask", toolArgs);
    if (value) await setLabels(hc, terminal, { [ASK]: value });
    return writeHookStdout({});
  }

  if (event === "PostToolUse" && toolName === "ask_question") {
    await setLabels(hc, terminal, { [ASK]: "", [LEGACY_ASK]: "" });
    return writeHookStdout({});
  }

  if (
    (event === "PreToolUse" || event === "PostToolUse") &&
    (toolName === "invoke_subagent" ||
      toolName === "manage_subagents" ||
      toolName === "swarm" ||
      toolName === "run_workflow")
  ) {
    const tracked = trackAgyToolEvent(readTracked(artifactDir), {
      phase: event === "PreToolUse" ? "pre" : "post",
      id: input.toolCall?.id ?? "",
      name: toolName,
      args: toolArgs,
      cwd: hookCwd(input),
      error: input.error,
      now: Date.now(),
    });
    writeScratchJson(artifactDir, STATE_FILE, tracked);
    await publishChildren(hc, terminal, conversationId, artifactDir, tracked);
    return writeHookStdout({});
  }

  if (event === "PreInvocation") {
    if (input.invocationNum === 0 && conversationId) {
      await setLabels(hc, terminal, {
        [SESSION]: sessionValue(ANTIGRAVITY_APP, conversationId),
      });
    }
    await publishChildren(hc, terminal, conversationId, artifactDir);
    return writeHookStdout({});
  }

  if (event === "Stop") {
    await setLabels(hc, terminal, { [ASK]: "", [LEGACY_ASK]: "" });
    await publishChildren(hc, terminal, conversationId, artifactDir);
    return writeHookStdout({});
  }

  return writeHookStdout({});
}

runHook(main);
