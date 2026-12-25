/** Claude Code habits in pi; one failing to load must not stop the other. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import aliases from "./pi/aliases.ts";
import completion from "./pi/completion.ts";
import stash from "./pi/stash.ts";

export default function (pi: ExtensionAPI) {
  for (const feature of [aliases, stash, completion]) {
    try {
      feature(pi);
    } catch (error) {
      pi.on("session_start", (_event, ctx) => {
        ctx.ui.notify(
          `claude-commands failed to load: ${error instanceof Error ? error.message : String(error)}`,
          "error",
        );
      });
    }
  }
}
