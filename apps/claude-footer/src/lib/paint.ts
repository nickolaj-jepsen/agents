/**
 * Painting the shared row for a terminal status line: each of the kit's colour roles becomes the
 * SGR sequence every terminal has, so the words and their importance are the same as pi's footer's
 * without either host's theme. Nothing else is emitted: a span with no role is the terminal's own
 * colour, and an unknown one is no colour at all rather than an escape a terminal might misread.
 */
import type { Role, Span } from "@agents/kit-core/lines.ts";

/** The SGR attributes of a role: the sixteen-colour palette, which every terminal draws. */
const SGR: Partial<Record<Role, string>> = {
  dim: "2",
  accent: "36",
  success: "32",
  warning: "33",
  error: "31",
  code: "36",
  // A link is underlined as well as coloured, the way a terminal shows one.
  link: "36;4",
  border: "2",
  plan: "36",
  edits: "35",
};

/** One span, painted. */
export const paintSpan = (span: Span): string => {
  const codes = [
    SGR[span.role ?? "text"],
    span.bold ? "1" : undefined,
    span.italic ? "3" : undefined,
  ]
    .filter((code): code is string => code !== undefined)
    .join(";");
  if (codes === "") return span.text;
  // One reset after each run: a terminal carries colour across cells until something stops it.
  return `\x1b[${codes}m${span.text}\x1b[0m`;
};

/** The whole row, painted. */
export const paintSpans = (spans: readonly Span[]): string => spans.map(paintSpan).join("");
