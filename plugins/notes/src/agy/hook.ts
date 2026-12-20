/**
 * Antigravity `SessionStart` hook for `notes`.
 * Links `.agents/store` in the session's checkout and injects `CONTEXT` when shared.
 */
import { hookCwd, systemMessageStep } from "@agents/agy/hooks-core.ts";
import { readHookStdin, writeHookStdout } from "@agents/agy/stdio.ts";
import { nodeHost } from "@agents/host/node.ts";
import { ensureAt, noticeText } from "@agents/notes/gather.ts";
import { CONTEXT, isShared, storeRoot } from "@agents/notes/store.ts";

async function main(): Promise<void> {
  const input = await readHookStdin();
  if (!input) return writeHookStdout({});
  const cwd = hookCwd(input);
  if (!cwd) return writeHookStdout({});
  const ensured = await ensureAt(nodeHost(), cwd, storeRoot(process.env)).catch(() => undefined);
  if (!ensured) return writeHookStdout({});
  const notice = noticeText(ensured);
  if (isShared(ensured)) {
    return writeHookStdout({
      injectSteps: [systemMessageStep(CONTEXT, notice ? `notes: ${notice}` : undefined)],
    });
  }
  if (notice) {
    return writeHookStdout({
      injectSteps: [systemMessageStep("", `notes: ${notice}`)],
    });
  }
  return writeHookStdout({});
}

main().catch(() => writeHookStdout({}));
