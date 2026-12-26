// Opening a note from a window on Windows, where the app table's programs are not: a note in VS Code
// and an HTML one in the browser, read from the distribution the notes are in.
import type { Handing } from "@agents/notes/gather.ts";
import type { Way } from "@agents/notes/hand.ts";
import { hc } from "herdr";
import { codeUrl, distroOf, explorerPath, type MachineLike } from "../../shared/platform.ts";
import { openUrl } from "../../shared/windows.ts";
import { notesMachine } from "./host.ts";

export interface HandNote {
  file: string;
}

export type { Handing, Way };

/** `handNote` for Windows: `{ app }`, or `{ problem }` in words. */
export async function handInWindows(note: HandNote, way: Way): Promise<Handing> {
  const name = notesMachine();
  const listed = await hc(["machine", "ls", "--json"]).catch(() => undefined);
  let distro: string | undefined;
  try {
    const parsed = JSON.parse(listed?.stdout ?? "{}") as { machines?: MachineLike[] };
    distro = distroOf(parsed.machines?.find((m) => m.name === name));
  } catch {
    // Told below, as a machine that is no distribution.
    distro = undefined;
  }
  if (!distro) return { problem: `Windows can't open a note that is on ${name ?? "Windows"}.` };
  const browser = way === "browser";
  const app = browser ? "your browser" : "VS Code";
  const at = browser ? explorerPath(note.file, distro) : codeUrl({ path: note.file, distro });
  const ran = await openUrl(at).catch(() => undefined);
  return ran?.code === 0 ? { app } : { problem: `Couldn't start ${app}.` };
}
