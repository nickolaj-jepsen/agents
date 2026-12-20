/**
 * Antigravity `PreInvocation` hook for `claude-peers`.
 * Drains unread peer messages from the session's JSONL inbox and injects them as a system message.
 */
import { readFileSync, renameSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { systemMessageStep } from "@agents/agy/hooks-core.ts";
import { readHookStdin, writeHookStdout } from "@agents/agy/stdio.ts";
import {
  formatInboxInjection,
  inboxPaths,
  parseInboxLines,
  type AgyInboxRecord,
} from "../lib/agy-inbox.ts";

function drainFile(file: string): AgyInboxRecord[] {
  const claimed = `${file}.${process.pid}.draining`;
  try {
    renameSync(file, claimed);
  } catch {
    return [];
  }
  try {
    const raw = readFileSync(claimed, "utf8");
    return parseInboxLines(raw);
  } catch {
    return [];
  } finally {
    try {
      unlinkSync(claimed);
    } catch {
      // Ignore cleanup errors.
    }
  }
}

async function main(): Promise<void> {
  const input = await readHookStdin();
  if (!input || input.hookEventName !== "PreInvocation") return writeHookStdout({});
  const conversationId = input.conversationId ?? "";
  if (!conversationId) return writeHookStdout({});
  const paths = inboxPaths({
    artifactDirectoryPath: input.artifactDirectoryPath,
    appDataDir: process.env.ANTIGRAVITY_APP_DATA_DIR,
    conversationId,
    runtimeDir: process.env.XDG_RUNTIME_DIR || tmpdir(),
  });
  const drained: AgyInboxRecord[] = [];
  for (const file of paths) drained.push(...drainFile(file));
  if (drained.length === 0) return writeHookStdout({});
  return writeHookStdout({
    injectSteps: [systemMessageStep(formatInboxInjection(drained))],
  });
}

main().catch(() => writeHookStdout({}));
