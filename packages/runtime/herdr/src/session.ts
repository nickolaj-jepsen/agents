/**
 * Which harness session runs in a terminal, as the value of the `SESSION` label: the bridge writes
 * it when the session starts or changes (`/clear`, `/resume`) and empties it when the session ends.
 * The sessions the updates tool knows (`agents status`) are joined to Herdr's terminals by it, so a
 * reload can be asked of the session in a terminal by the terminal's address.
 */
import { isRecord, parseValue, plainText } from "./text.ts";

export const SESSION_VERSION = 1;
export const SESSION_CAPS = { app: 40, id: 200 };
const MAX_SESSION_VALUE = 400;

export type Session = { app: string; id: string };

/** The label value for `app`'s session `id`, or `""` (which clears the label) without an id. */
export function sessionValue(app: string, id: string | null | undefined): string {
  const session = plainText(id, SESSION_CAPS.id);
  if (!session) return "";
  return JSON.stringify({ v: SESSION_VERSION, app: plainText(app, SESSION_CAPS.app), id: session });
}

/** The session a label value names, or null for anything this version's writer would not make. */
export function readSession(value: unknown): Session | null {
  const raw = parseValue(value, MAX_SESSION_VALUE);
  if (!isRecord(raw) || raw.v !== SESSION_VERSION) return null;
  const app = typeof raw.app === "string" ? raw.app : "";
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!app || !id || app !== plainText(app, SESSION_CAPS.app)) return null;
  if (id !== plainText(id, SESSION_CAPS.id)) return null;
  return { app, id };
}
