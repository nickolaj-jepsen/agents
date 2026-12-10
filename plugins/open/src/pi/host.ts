/**
 * What the shared gathering (`../lib/gather.ts`) asks of pi: the shared node host runs git, gh and
 * the probe and reads `open.json`, this starts the app, and the clipboard is pi's own (`/copy`'s).
 */
import { spawn } from "node:child_process";
import { copyToClipboard } from "@earendil-works/pi-coding-agent";
import { ACTIONS, type Action } from "@agents/actions/invoke.ts";
import { nodeHost as nodeShared } from "@agents/host/node.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Host, PressHost } from "../lib/gather.ts";

/**
 * Starts an app without waiting for it: a session of its own, no output, not held by pi.
 * @returns Whether it started.
 */
export function start(argv: string[], cwd?: string): Promise<boolean> {
  const [file, ...args] = argv;
  if (!file) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      const child = spawn(file, args, { cwd, detached: true, stdio: "ignore" });
      child.once("error", () => resolve(false));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

export async function copy(text: string): ReturnType<PressHost["copy"]> {
  try {
    await copyToClipboard(text);
    return { isCopied: true };
  } catch (error) {
    return { isCopied: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** A host that says what `open.json` got wrong through `report`. */
export const nodeHost = (report: Host["report"]): Host => ({ ...nodeShared(), report });

/** Whether `name` is one of the checkout actions another plugin may own. */
const isAction = (name: string): name is Action => (ACTIONS as readonly string[]).includes(name);

/**
 * A host that also carries a press out, and says how it went through `say`. A row that names
 * another plugin's command is handed to `runCommand`, which runs it once the menu is closed: the
 * command opens an experience of its own, and one overlay over another is not the person's.
 */
export const nodePressHost = (
  pi: ExtensionAPI,
  report: Host["report"],
  say: PressHost["say"],
  runCommand: (command: string) => boolean,
): PressHost => ({
  ...nodeHost(report),
  copy,
  start,
  say,
  runCommand: (command) => isAction(command) && runCommand(command),
});
