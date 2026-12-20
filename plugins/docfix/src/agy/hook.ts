/**
 * Antigravity lifecycle hook for `docfix`.
 * `PostToolUse` queues unread doc paths from `read_file` / `run_command`;
 * `PreInvocation` drains them and injects the one-time docfix reminder.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hookCwd, systemMessageStep } from "@agents/agy/hooks-core.ts";
import { readHookStdin, writeHookStdout } from "@agents/agy/stdio.ts";
import { nodeHost } from "@agents/host/node.ts";
import {
  drainPending,
  extractDocPaths,
  parseState,
  queuePending,
  type AgyDocfixState,
} from "../lib/agy-state.ts";
import { reminderFor } from "../lib/tool.ts";

function statePath(artifactDir: string | undefined): string | null {
  return artifactDir ? join(artifactDir, "scratch", ".docfix-state.json") : null;
}

function readState(file: string | null): AgyDocfixState {
  if (!file) return parseState(undefined);
  try {
    return parseState(readFileSync(file, "utf8"));
  } catch {
    return parseState(undefined);
  }
}

function writeState(file: string | null, state: AgyDocfixState): void {
  if (!file) return;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(state));
  } catch {
    // Best effort only.
  }
}

async function main(): Promise<void> {
  const input = await readHookStdin();
  if (!input) return writeHookStdout({});
  const file = statePath(input.artifactDirectoryPath);
  if (!file) return writeHookStdout({});
  const event = input.hookEventName ?? "";

  if (event === "PostToolUse" && !input.error) {
    const toolName = input.toolCall?.name ?? "";
    const paths = extractDocPaths(toolName, input.toolCall?.args ?? {});
    if (paths.length === 0) return writeHookStdout({});
    const next = queuePending(readState(file), paths);
    writeState(file, next);
    return writeHookStdout({});
  }

  if (event === "PreInvocation") {
    const current = readState(file);
    if (current.pending.length === 0) return writeHookStdout({});
    const { drained, next } = drainPending(current);
    writeState(file, next);
    const cwd = hookCwd(input);
    if (!cwd) return writeHookStdout({});
    const reminded = new Set<string>();
    const reminder = await reminderFor(nodeHost(), reminded, {
      cwd,
      session: input.conversationId ?? "agy",
      paths: drained,
    });
    if (!reminder) return writeHookStdout({});
    return writeHookStdout({
      injectSteps: [systemMessageStep(reminder)],
    });
  }

  return writeHookStdout({});
}

main().catch(() => writeHookStdout({}));
