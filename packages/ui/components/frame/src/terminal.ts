/** The captioned frame as styled lines: the one drawing both terminals paint. */
import { buttonRow } from "@agents/kit-buttons/terminal.ts";
import type { Button } from "@agents/kit-buttons/contract.ts";
import { controlStyle } from "@agents/kit-card/terminal.ts";
import {
  blank,
  cellWidth,
  line,
  span,
  spansWidth,
  truncateSpans,
  type Line,
  type Span,
} from "@agents/kit-core/lines.ts";
import { tokens } from "@agents/kit-core/tokens.ts";
import { captionFrameLayout, closeHit, type CaptionFrame } from "./contract.ts";

const confirmButtons = (keep: string): Button[] => [
  { label: "Discard", hotkey: "enter", hit: closeHit("discard"), essential: true },
  { label: "Keep", hotkey: keep, hit: closeHit("keep"), essential: true },
];

/**
 * Close, or the question it asks before the answers go: `undefined` when neither fits a top
 * edge `width` cells wide, which keeps seven of them for its own rule and a caption's start.
 */
export function closeSpans(
  width: number,
  {
    confirming,
    hover,
    question = "Discard answers?",
    keep = "esc",
  }: NonNullable<CaptionFrame["close"]>,
): Span[] | undefined {
  const room = width - 7;
  if (!confirming) {
    const label = width < 40 ? tokens.glyph.times : `Close ${tokens.glyph.times}`;
    if (cellWidth(label) > room) return undefined;
    return [
      span(label, {
        ...controlStyle({ highlighted: hover === "close" }),
        hit: closeHit("close"),
      }),
    ];
  }
  const buttonsWidth =
    cellWidth(`Discard ${tokens.glyph.enter}`) + tokens.gutter + cellWidth(`Keep [${keep}]`);
  if (room < buttonsWidth) return undefined;
  const prompt = question;
  // The question goes before the caption: while it is asked, it is what the frame is about.
  const lead =
    room >= buttonsWidth + tokens.gutter + cellWidth(prompt)
      ? [span(prompt, { role: "warning" })]
      : [];
  const buttons = confirmButtons(keep).map((b) => ({
    ...b,
    hovered: hover !== undefined && b.hit === closeHit(hover),
  }));
  return buttonRow(buttons, room, { lead })[0]?.spans;
}

/** Cells a title needs to be worth cutting into. */
const MIN_TITLE = 8;

const ruleSpan = (n: number) => span(tokens.glyph.rule.repeat(Math.max(0, n)), { role: "border" });

/** `words ── words`: the parts of a rule's caption, a short rule between two. */
export const captionParts = (parts: readonly Span[][]): Span[] =>
  parts
    .filter((part) => part.length)
    .flatMap((part, i) => (i ? [span(" "), ruleSpan(tokens.gutter), span(" "), ...part] : part));

export type CaptionRule = {
  width: number;
  /** The words at the rule's start, after its first cell. */
  caption?: Span[];
  /** A control at the rule's end. */
  end?: Span[];
  /** Cells of rule after the control: the frame's corner. @default 0 */
  tail?: number;
};

/** Cells of a caption rule its caption can take: the rest are its rules and its control. */
export const captionRoom = ({ width, end = [], tail = 0 }: Omit<CaptionRule, "caption">) =>
  Math.max(0, width - 3 - (end.length ? spansWidth(end) + 2 + (tail ? tail + 1 : 0) : 1));

/**
 * `─ words ── words ──────── control ─`: a rule across `width` cells with a caption at its
 * start and a control at its end. The one rule a frame's top and a section's heading are.
 */
export function captionRule({ width, caption = [], end = [], tail = 0 }: CaptionRule): Line {
  const label = truncateSpans(caption, captionRoom({ width, end, tail }));
  const head = spansWidth(label) ? [ruleSpan(1), span(" "), ...label, span(" ")] : [];
  const close = end.length ? [span(" "), ...end, ...(tail ? [span(" "), ruleSpan(tail)] : [])] : [];
  const spans = [...head, ruleSpan(width - spansWidth(head) - spansWidth(close)), ...close];
  return line(truncateSpans(spans, width));
}

/**
 * A frame's top edge, `width` cells of rule: the title or caption at its left, and Close or its
 * question at its right, a cell of rule after it for the corner.
 */
export function frameTop(f: Pick<CaptionFrame, "width" | "title" | "caption" | "close">): Line {
  const { width } = f;
  const action = (f.close && closeSpans(width, f.close)) || undefined;
  // A frame keeps a cell of rule more than the rule itself needs after its caption.
  const limit = Math.max(0, captionRoom({ width, end: action, tail: 1 }) - 1);
  const content = typeof f.caption === "function" ? f.caption(limit) : f.caption;
  // A title cut to a few letters says nothing: below that it goes.
  const label =
    content || limit >= MIN_TITLE
      ? truncateSpans(content ?? [span(f.title, { role: "accent", bold: true })], limit)
      : [];
  return captionRule({ width, caption: label, end: action, tail: 1 });
}

/** A frame's rows in the three parts a scrolling body needs: the head and foot stay put. */
export type FrameParts = { head: Line[]; body: Line[]; foot: Line[] };

/**
 * `captionFrame` cut where a scrolling body goes: the top rule and its blank row, the body, and
 * the notice, the buttons and the bottom rule. Where `can(ctx, "scrollBody")`, paint the three
 * with `scrollPane` and the engine scrolls the middle; `captionFrame` is the same rows in one.
 */
export function captionFrameParts(f: CaptionFrame): FrameParts {
  const { width } = f;
  const inner = Math.max(0, width - 2 * captionFrameLayout.x);
  const pad = span(" ".repeat(captionFrameLayout.x));
  const row = (l: Line | undefined): Line =>
    l && (l.spans.length || l.slot)
      ? { ...l, spans: [pad, ...truncateSpans(l.spans, inner)] }
      : blank();
  return {
    head: [frameTop(f), blank()],
    body: f.body.map(row),
    foot: [row(f.notice), row(f.footer), line([ruleSpan(width)])],
  };
}

/** An inline form between two rules: a caption and Close in the top one, the body set in. */
export function captionFrame(f: CaptionFrame): Line[] {
  const { head, body, foot } = captionFrameParts(f);
  return [...head, ...body, ...foot];
}
