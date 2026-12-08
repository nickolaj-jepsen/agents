/** The notice and the empty state as styled lines: the one drawing both terminals paint. */
import {
  clamp,
  line,
  textOf,
  truncateSpans,
  wrapSpans,
  type Line,
} from "@agents/kit-core/lines.ts";
import type { EmptyStateProps, NoticeTerminal } from "./contract.ts";

/** The cells a moving state keeps for its mark, ahead of its words. */
const MARK_CELLS = "  ";

/**
 * One line telling the person what just happened, in the role of its status, cut to the room
 * with `…`. A terminal has no icon: the words take the status's colour, and a span with no role
 * takes it too.
 */
export function notice({
  text,
  width,
  status = "warning",
  isWrapped = false,
  isMoving = false,
}: NoticeTerminal): Line[] {
  // A pending state is quiet words in a terminal, unless the caller says it moves: the line then
  // holds a `spinner` slot, which the painter draws moving and whose spans stand where it cannot.
  const role = status === "pending" ? "dim" : status;
  if (isMoving && status === "pending") {
    // Two cells stand ahead of the words for the mark, which the painter sets in them: the words
    // are cut to the room that leaves, and the spinner's label is the words as they are drawn.
    const room = Math.max(1, width - MARK_CELLS.length);
    const [row] = notice({ text, width: room, status, isWrapped: false });
    return row
      ? [
          {
            ...row,
            spans: [{ text: MARK_CELLS }, ...row.spans],
            slot: { kind: "spinner", label: textOf(row) },
          },
        ]
      : [];
  }
  if (typeof text !== "string") {
    const styled = text.map((s) => ({ ...s, role: s.role ?? role }));
    return isWrapped
      ? wrapSpans(styled, width).map((row) => line(row))
      : [line(truncateSpans(styled, width))];
  }
  const rows = isWrapped ? clamp(text, width) : clamp(text, width, { min: 1, max: 1 });
  return rows.map((row) => line([{ text: row, role }]));
}

/**
 * What a list says when there is nothing in it: dim words standing in for its rows, wrapped.
 * Say what is missing and, if it helps, what makes rows appear.
 */
export function emptyState({ text, width }: EmptyStateProps<"pi" | "claude-terminal">): Line[] {
  return clamp(text, width).map((row) => line([{ text: row, role: "dim" }]));
}
