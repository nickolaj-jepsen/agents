/**
 * The stand-in this package's status scenario loads beside the row: another extension's footer
 * statuses. The first carries a terminal colour, a newline and a tab, which the row must draw as
 * one plain line; the second is wide, so the row's measure is cells and not characters.
 *
 * It is a scenario asset, not part of the plugin: the driver loads it with `-e`, and nothing ships
 * from it.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const STATUSES = {
  "a-lint": "lint \u001b[32mok\u001b[0m",
  "b-build": "build\tone\ntwo  一斉",
};

export default function standIn(pi: ExtensionAPI) {
  pi.on("session_start", (_event, ctx) => {
    for (const [key, text] of Object.entries(STATUSES)) ctx.ui.setStatus(key, text);
  });
}
