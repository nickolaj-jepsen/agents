// Reads the machine's file (`machine.ts` says what is in it) through Herdr: where the config
// folder is, then the file's text. Never rejects: a file that cannot be read is no file.
import { home, readTextFile } from "herdr";
import { xdgConfigHome } from "./env.ts";
import { machineFacts, machinePath, type MachineFacts } from "./machine.ts";

/** The machine's facts as the file holds them now. Cheap enough to ask before each use. */
export async function loadMachine(): Promise<MachineFacts> {
  const path = machinePath({ HOME: home(), XDG_CONFIG_HOME: await xdgConfigHome() });
  const text = path ? await readTextFile(path).catch(() => null) : null;
  return machineFacts(text);
}
