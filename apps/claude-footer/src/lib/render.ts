/**
 * One line, ready to print: the shared footer layout over the shared parts, painted for a terminal.
 * Claude draws a status line two cells in from the left edge and under its prompt, so the row asks
 * for no inset of its own and is laid out in what is left of the terminal — the width the layout is
 * given, never the terminal's own.
 */
import { layoutFooter } from "@agents/status/footer.ts";
import type { GitState } from "@agents/status/git.ts";
import type { FooterConfig } from "./config.ts";
import type { StatusInput } from "./input.ts";
import { paintSpans } from "./paint.ts";
import { footerInput } from "./parts.ts";

/**
 * Cells Claude keeps for itself: its own two-cell indent on the left, and the two it leaves as a
 * margin on the right. A line drawn 158 cells wide in a 160-column terminal was clipped to 156 with
 * an ellipsis of Claude's, so the row is laid out in `COLUMNS - 4` and its last cells are its own.
 */
export const INDENT = 4;

/** The terminal a status line is drawn to when the host named none (`COLUMNS`). */
export const DEFAULT_COLUMNS = 100;

export type LineOptions = {
  /** The session's home, which decides how the checkout's path is shortened. */
  home: string;
  /** What the machine chose to add to the row; nothing, unless it configured something. */
  config?: FooterConfig;
  /** The terminal's width in cells; the host's own indent comes off it. */
  columns?: number;
};

/** The row as `renderLine` paints it, span by span. */
export const lineSpans = (input: StatusInput, git: GitState | null, options: LineOptions) =>
  layoutFooter(
    Math.max(1, (options.columns ?? DEFAULT_COLUMNS) - INDENT),
    footerInput(input, git, { home: options.home, config: options.config }),
    undefined,
    0,
  ).spans;

/** The status line: one row of painted text, without a newline. */
export const renderLine = (input: StatusInput, git: GitState | null, options: LineOptions) =>
  paintSpans(lineSpans(input, git, options));
