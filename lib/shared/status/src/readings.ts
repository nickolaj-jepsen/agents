/**
 * The readings both harnesses put on their line: the share of the model's window the session has
 * used, and the effort level the session is reasoning at. Pure data in, spans out, so the two hosts
 * say the same thing about the same measurement — and a spec can pin it without a terminal.
 *
 * The colour is the alarm: a reading worth acting on is the only one that leaves the neutral role,
 * so a full window reads as a warning wherever it is drawn.
 */
import type { Role } from "@agents/kit-core/lines.ts";
import { formatTokens } from "./format.ts";
import type { Part } from "./line.ts";

/** A fill at or above these is worth looking at. */
export const WARN_PCT = 60;
export const ERROR_PCT = 85;

/** Only a context fill worth acting on leaves the neutral colour. */
export const contextRole = (percent: number | undefined): Role =>
  percent !== undefined && percent >= ERROR_PCT
    ? "error"
    : percent !== undefined && percent >= WARN_PCT
      ? "warning"
      : "dim";

/**
 * The context reading: its share of the window, and the window itself dimmed after it. Absent when
 * the host reports no percentage, since a `?` would read as a measurement that went wrong; the
 * window is left out when the model declares none. `action` names what a click does, where the host
 * has a control there.
 */
export const contextPart = (
  percent: number | null | undefined,
  window = 0,
  action?: string,
): Part | undefined => {
  if (percent === undefined || percent === null || !Number.isFinite(percent)) return undefined;
  const share = Math.max(0, Math.min(100, percent));
  const pct = `${Math.floor(share)}%`;
  const rest = window > 0 ? ` / ${formatTokens(window)}` : "";
  return {
    id: "context",
    ...(action ? { action } : {}),
    text: `${pct}${rest}`,
    spans: [
      { text: pct, role: contextRole(share) },
      ...(rest ? [{ text: rest, role: "dim" as const }] : []),
    ],
  };
};

// Font Awesome, the Nerd Font range: the bolt reads as effort in both hosts' lines. One space
// follows it, because these fonts draw the glyph into its own cells.
export const EFFORT_GLYPH = "\uf0e7";

/** The effort level the session is reasoning at, as the chip both hosts draw it. */
export const effortPart = (level: string | undefined, style: Omit<Part, "id" | "text"> = {}) => {
  const text = (level ?? "").trim();
  if (!text) return undefined;
  return { id: "effort", text: `${EFFORT_GLYPH} ${text}`, ...style } satisfies Part;
};
