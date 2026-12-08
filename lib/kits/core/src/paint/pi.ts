/** Paints styled lines for pi: theme colours, and where each control is on its row. */
import { getMarkdownTheme, type Theme } from "@earendil-works/pi-coding-agent";
import {
  type DefaultTextStyle,
  Markdown,
  type MarkdownTheme,
  truncateToWidth,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { ELLIPSIS, type Line, type Role, type Slot, type Span } from "../lines.ts";
import { ctxOf, type Ctx, type Events } from "../surfaces.ts";

type ThemeColor = Parameters<Theme["fg"]>[0];

const ROLE: Record<Role, ThemeColor> = {
  text: "text",
  dim: "dim",
  accent: "accent",
  success: "success",
  warning: "warning",
  error: "error",
  code: "mdCode",
  link: "mdLink",
  border: "borderMuted",
  // pi draws no permission mode; the nearest of its own colours.
  plan: "syntaxType",
  edits: "syntaxKeyword",
};

/** One span in the theme: a span with no role keeps the terminal's own colour. */
export function paintSpan(theme: Theme, s: Span): string {
  let out = s.role ? theme.fg(ROLE[s.role], s.text) : s.text;
  if (s.bold) out = theme.bold(out);
  if (s.italic) out = theme.italic(out);
  if (s.underline) out = theme.underline(out);
  if (s.inverse) out = theme.inverse(out);
  return out;
}

export const paintSpans = (theme: Theme, spans: readonly Span[]) =>
  spans.map((s) => paintSpan(theme, s)).join("");

/** Where a control is on a painted row, in cells from its start. */
export type Cell = { start: number; end: number; hit: string };

/**
 * The rows kept for the host's text field: what is painted before and after it on its first
 * row (`lead`) and on those under it (`hang`), and its cells.
 */
export type Field = {
  row: number;
  rows: number;
  lead: string;
  hang: string;
  tail: string;
  width: number;
};

export type Painted = {
  lines: string[];
  /**
   * The rows a text field goes in: the caller sets `lead + field + tail` on the first, and
   * `hang + field + tail` on each other row its field fills.
   */
  fields: Field[];
  /** The control each row belongs to whole, by row. */
  hits: (string | undefined)[];
  /** The controls on each row and the cells they take, by row. */
  cells: Cell[][];
};

function markdownTheme(theme: Theme): MarkdownTheme {
  const color = (role: ThemeColor) => (text: string) => theme.fg(role, text);
  return {
    heading: color("mdHeading"),
    link: color("mdLink"),
    linkUrl: color("mdLinkUrl"),
    code: color("mdCode"),
    codeBlock: color("mdCodeBlock"),
    codeBlockBorder: color("mdCodeBlockBorder"),
    quote: color("mdQuote"),
    quoteBorder: color("mdQuoteBorder"),
    hr: color("mdHr"),
    listBullet: color("mdListBullet"),
    bold: (text) => theme.bold(text),
    italic: (text) => theme.italic(text),
    underline: (text) => theme.underline(text),
    strikethrough: (text) => theme.strikethrough(text),
    highlightCode(code, lang) {
      // The highlighter uses pi's global theme; a catalogue story may load a separate module.
      try {
        return (
          getMarkdownTheme().highlightCode?.(code, lang) ??
          code.split("\n").map(color("mdCodeBlock"))
        );
      } catch {
        return code.split("\n").map(color("mdCodeBlock"));
      }
    },
  };
}

/**
 * Block Markdown by pi's own renderer, at most `max` lines, the last of a cut one ending in
 * `…`. A line in a default style ends with it still open and pi pads every line to the
 * terminal's edge, so each is closed here.
 */
export function markdownLines(
  theme: Theme,
  text: string,
  width: number,
  style?: DefaultTextStyle,
  max = Infinity,
): string[] {
  const lines = new Markdown(text, 0, 0, markdownTheme(theme), style)
    .render(width)
    .map((row) => row.trimEnd());
  if (lines.length > max) {
    lines.length = Math.max(0, max);
    const last = lines.pop();
    if (last !== undefined)
      lines.push(
        truncateToWidth(last, Math.max(0, width - 1), "") + (style?.color ?? String)(ELLIPSIS),
      );
  }
  return lines.map((row) => `${row}\x1b[0m`);
}

const slotRows = (theme: Theme, slot: Extract<Slot, { kind: "markdown" }>) =>
  markdownLines(
    theme,
    slot.text,
    slot.width,
    slot.isDim ? { color: (text) => theme.fg("dim", text) } : undefined,
    slot.max,
  ).map((row) => " ".repeat(slot.indent) + row);

/**
 * The drawing context of pi: what the surface can do, and `press`, `input` and `submit`. pi
 * reports the pointer and the keys to the extension, which routes them here (`pressAt`).
 */
export const piCtx = (events: Partial<Events> = {}): Ctx<"pi"> => ctxOf("pi", events);

/** The marks a moving state takes in turn, and how long each stays. */
export const SPINNER_MARKS = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
export const SPINNER_MS = 100;

/** The frame of the moving mark at `now`: the extension redraws every `SPINNER_MS` to change it. */
export const spinnerFrame = (now: number) => Math.floor(now / SPINNER_MS);

export type PaintOptions = {
  /** Pad every row with spaces to `width`: for a frame laid over something else. */
  fill?: boolean;
  /**
   * The frame a `spinner` slot is drawn at (`spinnerFrame`), for a caller that redraws on a timer.
   * Without one the slot's own spans, the quiet words, stand.
   */
  frame?: number;
};

/**
 * @param width pi's own measure has the last word: a line it counts wider is cut, since pi
 * refuses a render with one that does not fit.
 */
export function paintLines(
  theme: Theme,
  lines: readonly Line[],
  width: number,
  { fill = false, frame }: PaintOptions = {},
): Painted {
  const out: Painted = { lines: [], fields: [], hits: [], cells: [] };
  const push = (text: string, hit: string | undefined, cells: Cell[]) => {
    const fit = visibleWidth(text) > width ? truncateToWidth(text, width, "") : text;
    out.lines.push(fill ? fit + " ".repeat(Math.max(0, width - visibleWidth(fit))) : fit);
    out.hits.push(hit);
    out.cells.push(cells);
  };
  for (const l of lines) {
    if (l.slot?.kind === "input") {
      const lead = paintSpans(theme, l.slot.lead);
      const tail = paintSpans(theme, l.slot.tail ?? []);
      const hang = l.slot.hang ? paintSpans(theme, l.slot.hang) : " ".repeat(visibleWidth(lead));
      const rows = l.slot.rows ?? 1;
      out.fields.push({ row: out.lines.length, rows, lead, hang, tail, width: l.slot.width });
      push(lead + " ".repeat(l.slot.width) + tail, undefined, []);
      // Blank until the caller sets its field in: one of a single row leaves these as they are.
      const under = hang + " ".repeat(l.slot.width) + tail;
      for (let row = 1; row < rows; row++) push(under, undefined, []);
      continue;
    }
    // An image or a link has no pi component: its spans (the alt text, the path) are the drawing.
    if (l.slot?.kind === "markdown") {
      for (const row of slotRows(theme, l.slot)) push(row, l.hit, []);
      continue;
    }
    const cells: Cell[] = [];
    let at = 0;
    let text = "";
    // A moving state's mark stands in the last two blank cells ahead of its words.
    let spans = l.spans;
    if (l.slot?.kind === "spinner" && frame !== undefined) {
      // The words' first span; a sheet's edge before it is not blank either.
      const { label } = l.slot;
      const at = spans.findIndex((s) => s.text.trim() !== "" && label.startsWith(s.text));
      const lead = spans[at - 1];
      if (at > 0 && lead && lead.text.length >= 2 && lead.text.trim() === "") {
        spans = [
          ...spans.slice(0, at - 1),
          { ...lead, text: lead.text.slice(2) },
          { text: `${SPINNER_MARKS[Math.abs(frame) % SPINNER_MARKS.length]} `, role: "accent" },
          ...spans.slice(at),
        ];
      }
    }
    for (const s of spans) {
      const end = at + visibleWidth(s.text);
      const last = cells[cells.length - 1];
      if (s.hit !== undefined) {
        if (last && last.hit === s.hit && last.end === at) last.end = end;
        else cells.push({ start: at, end, hit: s.hit });
      }
      text += paintSpan(theme, s);
      at = end;
    }
    // A row that is one control is pressed on its own text, not on the room after it.
    if (l.hit !== undefined && !cells.length) {
      const drawn = visibleWidth(
        l.spans
          .map((s) => s.text)
          .join("")
          .trimEnd(),
      );
      if (drawn > 0) cells.push({ start: 0, end: drawn, hit: l.hit });
    }
    push(text, l.hit, cells);
  }
  return out;
}

/** One line painted, for where a caller places rows itself. */
export function paintLine(theme: Theme, l: Line, width: number) {
  const painted = paintLines(theme, [l], width);
  return { text: painted.lines[0] ?? "", cells: painted.cells[0] ?? [] };
}

/** The control at cell `x` of a painted row. */
export const cellAt = (cells: readonly Cell[] | undefined, x: number) =>
  cells?.find((cell) => x >= cell.start && x < cell.end);

/**
 * A click at `(row, x)` of a painted drawing: presses the control there through the context.
 * @returns Whether a control was there.
 */
export function pressAt(ctx: Pick<Ctx<"pi">, "press">, painted: Painted, row: number, x: number) {
  const hit = cellAt(painted.cells[row], x)?.hit ?? painted.hits[row];
  if (hit === undefined) return false;
  ctx.press(hit);
  return true;
}

/** Lines painted, for where only the rows are wanted. */
export const draw = (theme: Theme, lines: readonly Line[], width: number) =>
  paintLines(theme, lines, width).lines;

/** One run of text in a style of the kit. */
export const paintText = (theme: Theme, text: string, style: Omit<Span, "text"> = {}) =>
  paintSpan(theme, { ...style, text });

/** Cells a painted row takes, by pi's measure. */
export const paintedWidth = (text: string) => visibleWidth(text);

/** A painted row cut with `…` or padded with spaces to exactly `width` cells. */
export const fitPainted = (text: string, width: number) =>
  truncateToWidth(text, Math.max(0, width), ELLIPSIS, true);

/** A painted row cut to `width` cells, with nothing to mark the cut. */
export const cutPainted = (text: string, width: number) =>
  truncateToWidth(text, Math.max(0, width), "");
