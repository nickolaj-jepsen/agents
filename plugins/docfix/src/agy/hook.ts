/**
 * Antigravity lifecycle hook for `docfix`.
 * `PostToolUse` queues unread doc paths from `read_file` / `run_command`;
 * `PreInvocation` drains them and injects the one-time docfix reminder.
 */
import { hookCwd, systemMessageStep } from "@agents/agy/hooks-core.ts";
import {
  readHookStdin,
  readScratchJson,
  runHook,
  writeHookStdout,
  writeScratchJson,
} from "@agents/agy/stdio.ts";
import { nodeHost } from "@agents/host/node.ts";
import {
  drainPending,
  extractDocPaths,
  parseState,
  queuePending,
  type AgyDocfixState,
} from "../lib/agy-state.ts";
import { reminderFor } from "../lib/tool.ts";

const STATE_FILE = ".docfix-state.json";

const readState = (artifactDir: string | undefined): AgyDocfixState => {
  const raw = readScratchJson<unknown>(artifactDir, STATE_FILE);
  return parseState(raw ? JSON.stringify(raw) : undefined);
};

async function main(): Promise<void> {
  const input = await readHookStdin();
  if (!input) return writeHookStdout({});
  const artifactDir = input.artifactDirectoryPath;
  if (!artifactDir) return writeHookStdout({});
  const event = input.hookEventName ?? "";

  if (event === "PostToolUse" && !input.error) {
    const toolName = input.toolCall?.name ?? "";
    const paths = extractDocPaths(toolName, input.toolCall?.args ?? {});
    if (paths.length === 0) return writeHookStdout({});
    writeScratchJson(artifactDir, STATE_FILE, queuePending(readState(artifactDir), paths));
    return writeHookStdout({});
  }

  if (event === "PreInvocation") {
    const current = readState(artifactDir);
    if (current.pending.length === 0) return writeHookStdout({});
    const { drained, next } = drainPending(current);
    writeScratchJson(artifactDir, STATE_FILE, next);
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

runHook(main);
