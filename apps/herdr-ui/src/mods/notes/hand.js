// Generated from packages/runtime/notes/src/hand.ts by apps/herdr-ui/scripts/notes-core.js, with its types stripped:
// that file is the one copy of this logic, and the specs fail when this is out of date.
// Run `pnpm turbo run notes-core --filter=@nickolaj-jepsen/herdr-ui`; don't edit this.
/**
 * Handing a note to something else: the app a file goes to, the browser an HTML note goes to,
 * and the size past which a note is not read in the harness. Pure: a harness loads the apps
 * (`@agents/launch`), starts the command and reads the file.
 */
import { choices, preferred } from "./launch.js";

/** A note larger than this is not read in the harness. */
export const MAX_READ_BYTES = 256 * 1024;

/** `1.2 MiB`, `300 KiB`: a file's size in the fewest letters. */
export const sizeText = (bytes) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
    : `${Math.max(1, Math.round(bytes / 1024))} KiB`;

/** Why a note of `bytes` is not read here; nothing for one that is. */
export const tooLarge = (bytes) =>
  bytes > MAX_READ_BYTES
    ? `This note is ${sizeText(bytes)}, too large to read here. Open hands it to an app.`
    : undefined;

/** The `file://` link of a path, each part of it encoded. */
export const fileUrl = (path) => `file://${path.split("/").map(encodeURIComponent).join("/")}`;

/** Where a note is handed: the default app for a file, or the browser. */

/**
 * The command that opens `file` the given way: the first installed app that takes a file, or
 * the first that takes a link.
 */
export function handOff(apps, installed, file, way) {
  const offered =
    way === "browser"
      ? choices(apps, installed, { kind: "url", url: fileUrl(file) })
      : choices(apps, installed, { kind: "file", file });
  const choice = preferred(offered);
  if (choice?.argv) return { argv: choice.argv, cwd: choice.cwd, label: choice.app.label };
  return { problem: nothingTook(offered, way) };
}

/** `Mine is not set up`, `Lazygit has no terminal to run it in`: why an app there cannot run. */
const whyNot = (choice) =>
  choice.unavailable === "no terminal to run it in"
    ? `${choice.app.label} has no terminal to run it in`
    : `${choice.app.label} is ${choice.unavailable ?? "not available"}`;

/**
 * Why nothing took the note. An app that is installed but cannot run says so, and names itself,
 * so a terminal program with no terminal is not mistaken for an app that is not there; only
 * apps that are not installed, or none at all, get the words that say where to add one.
 */
function nothingTook(offered, way) {
  const blocked = offered.filter(
    (choice) => choice.unavailable !== undefined && choice.unavailable !== "not installed",
  );
  const [first] = blocked;
  if (!first)
    return way === "browser"
      ? "No app that opens a link is installed, so there is nothing to open the note in."
      : "No app that opens a file is installed. Add one to ~/.config/agents/open.json.";
  const more = blocked.length > 1 ? ` (and ${blocked.length - 1} more)` : "";
  return `${whyNot(first)}${more}, so there is nothing to open the note in.`;
}
