/**
 * Which Herdr terminal a session runs in, read off the label `plugins/herdr-bridge` writes on it.
 *
 * The label's key and shape are `packages/runtime/herdr/src/session.ts`'s. They are read here a
 * second time because this tool runs from its own sources with no dependency to import; a value that
 * is not the one it knows names no session.
 *
 * Herdr is asked only from inside one of its terminals: there its core runs already, and a command
 * that finds none would start one. Like the rest of `--live` it is best effort: without Herdr, its
 * client or the plugin there is nothing to say, and nothing fails.
 */
import { execFileSync } from "node:child_process";
import type { Environment } from "./core/paths.ts";

const SESSION_LABEL = "agents.session";
const SESSION_VERSION = 1;
const HC_TIMEOUT_MS = 2000;

/** The apps that write the label, as they report themselves to Herdr. */
export const CLAUDE_APP = "claude-code";
export const PI_APP = "pi";
export const AGY_APP = "antigravity";

export type HerdrSession = {
  /** The terminal's address on this machine, such as `t1mr`. */
  address: string;
  app: string;
  id: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** An address as Herdr writes one for this machine's terminals. */
export const isAddress = (value: string): boolean => /^t[0-9a-z]+$/.test(value);

/** The session a terminal's record (`hc get --json`) names, when the app in it now wrote it. */
export function sessionOf(record: unknown): HerdrSession | undefined {
  if (!isRecord(record) || typeof record.address !== "string") return undefined;
  const label = isRecord(record.labels) ? record.labels[SESSION_LABEL] : undefined;
  const value = typeof label === "string" ? json(label) : undefined;
  if (!isRecord(value) || value.v !== SESSION_VERSION) return undefined;
  const { app, id } = value;
  if (typeof app !== "string" || typeof id !== "string" || !/^[\w.-]+$/.test(id)) return undefined;
  // An agent that was killed leaves its label; the program that follows reports another app, or none.
  if (!isRecord(record.status) || record.status.app !== app) return undefined;
  return { address: record.address, app, id };
}

/** The sessions in this machine's Herdr terminals, by address; none when Herdr cannot be asked. */
export function herdrSessions(env: Environment): HerdrSession[] {
  if (!env.HC_TERMINAL_ID) return [];
  const hc = (...args: string[]): unknown => {
    try {
      const out = execFileSync(env.HERDR_HC || "hc", [...args, "--json"], {
        encoding: "utf8",
        env,
        timeout: HC_TIMEOUT_MS,
        stdio: ["ignore", "pipe", "ignore"],
      });
      return json(out);
    } catch {
      return undefined;
    }
  };
  const listed = hc("ls");
  const terminals = isRecord(listed) && Array.isArray(listed.terminals) ? listed.terminals : [];
  const sessions: HerdrSession[] = [];
  for (const terminal of terminals) {
    // `ls` has no labels, so each agent's record is read; another machine's sessions are its own.
    if (!isRecord(terminal) || typeof terminal.address !== "string") continue;
    if (!isAddress(terminal.address)) continue;
    if (terminal.agent !== CLAUDE_APP && terminal.agent !== PI_APP && terminal.agent !== AGY_APP) {
      continue;
    }
    const session = sessionOf(hc("get", terminal.address));
    if (session) sessions.push(session);
  }
  return sessions;
}
