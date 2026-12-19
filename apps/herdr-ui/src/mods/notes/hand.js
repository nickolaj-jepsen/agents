// Opening a note from a window on Windows, where the app table's programs are not: a note in VS Code
// and an HTML one in the browser, read from the distribution the notes are in.
import { hc } from "herdr";
import { codeUrl, distroOf, explorerPath } from "../../shared/platform.js";
import { openUrl } from "../../shared/windows.js";
import { notesMachine } from "./host.js";

/** `handNote` for Windows: `{ app }`, or `{ problem }` in words. */
export async function handInWindows(note, way) {
  const name = notesMachine();
  const listed = await hc(["machine", "ls", "--json"]).catch(() => undefined);
  let distro;
  try {
    distro = distroOf(JSON.parse(listed?.stdout ?? "{}").machines?.find((m) => m.name === name));
  } catch {
    // Told below, as a machine that is no distribution.
  }
  if (!distro) return { problem: `Windows can't open a note that is on ${name ?? "Windows"}.` };
  const browser = way === "browser";
  const app = browser ? "your browser" : "VS Code";
  const at = browser ? explorerPath(note.file, distro) : codeUrl({ path: note.file, distro });
  const ran = await openUrl(at).catch(() => undefined);
  return ran?.code === 0 ? { app } : { problem: `Couldn't start ${app}.` };
}
