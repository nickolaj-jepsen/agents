// Reads the machine's file (`machine.js` says what is in it) through Herdr: where the config
// folder is, then the file's text. Never rejects: a file that cannot be read is no file.
import { exec, home, readTextFile } from "herdr";
import { machineFacts, machinePath } from "./machine.js";
import { windowsHere } from "./windows.js";

/** The machine's facts as the file holds them now. Cheap enough to ask before each use. */
export async function loadMachine() {
  const env = windowsHere()
    ? undefined
    : await exec("sh", ["-c", 'printf "%s\\n" "${XDG_CONFIG_HOME-}"']).catch(() => undefined);
  const path = machinePath({ HOME: home(), XDG_CONFIG_HOME: env?.stdout.trim() || undefined });
  const text = path ? await readTextFile(path).catch(() => null) : null;
  return machineFacts(text);
}
