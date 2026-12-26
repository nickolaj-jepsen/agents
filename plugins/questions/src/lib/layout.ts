/** Pure frame geometry, windowing, pagination, and mouse hit-testing helpers. */
import { CARD_INSET, NOTE_LABEL } from "@agents/kit-card/terminal.ts";
import { cellWidth } from "@agents/kit-core/lines.ts";
import { tokens, widthCap } from "@agents/kit-core/tokens.ts";
import { captionFrameLayout } from "@agents/kit-frame/contract.ts";
import type { EditField, Item } from "./types.ts";

export const MIN_WIDTH = 28;
export const RESERVED_ROWS = 10;
export const MAX_ROWS = 24;
export const GAP = " ".repeat(tokens.gutter);
/** The cells a card's row keeps for the pointer. */
export const INSET = cellWidth(CARD_INSET);

export interface FrameLayout {
  readonly split: boolean;
  readonly inset: number;
  readonly contentWidth: number;
  readonly inner: number;
  readonly budget: number;
  readonly choiceWidth: number;
}

export interface WindowSlice {
  readonly start: number;
  readonly end: number;
  readonly maxOffset: number;
}

export interface PageWindow {
  readonly fits: boolean;
  readonly start: number;
  readonly end: number;
  readonly limit: number;
  readonly overflow: boolean;
  readonly above: number;
  readonly below: number;
}

export type ReviewSlice =
  | { readonly mode: "spaced"; readonly maxOffset: 0 }
  | { readonly mode: "compact"; readonly maxOffset: 0 }
  | {
      readonly mode: "scrolled";
      readonly start: number;
      readonly end: number;
      readonly maxOffset: number;
      readonly total: number;
    };

export interface RowRange {
  readonly start: number;
  readonly end: number;
}

export interface PreviewBounds {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
}

export interface HitEntry {
  readonly item: Item;
  readonly to: number;
}

export function letter(index: number): string {
  return String.fromCharCode(65 + index);
}

export function writeInLead(index: number): string {
  return `${GAP}${letter(index)} › `;
}

/** Frame geometry for a terminal size, or `null` when narrower than `MIN_WIDTH`. */
export function computeFrameLayout(
  width: number,
  terminalRows: number,
  hasPreview: boolean,
): FrameLayout | null {
  if (width < MIN_WIDTH) return null;
  const split = hasPreview && width >= tokens.splitFrom;
  const inset = 2 * captionFrameLayout.x;
  const contentWidth = split ? widthCap("split", width) : Math.min(width, tokens.prose + inset);
  const inner = contentWidth - inset;
  const budget = Math.max(
    9,
    Math.min(MAX_ROWS, terminalRows - RESERVED_ROWS) - captionFrameLayout.chrome,
  );
  const choiceWidth = split ? Math.floor((inner - GAP.length) * tokens.splitRatio) : inner;
  return { split, inset, contentWidth, inner, budget, choiceWidth };
}

/** Clamp a scroll offset and compute the visible `[start, end)` window. */
export function sliceWindow(total: number, offset: number, room: number): WindowSlice {
  const safeRoom = Math.max(0, room);
  const maxOffset = Math.max(0, total - safeRoom);
  const start = Math.min(Math.max(0, offset), maxOffset);
  const end = Math.min(total, start + safeRoom);
  return { start, end, maxOffset };
}

/**
 * Paginate variable-height choice blocks into stable pages that keep choices
 * whole when possible and keep `focusedRow` in view.
 */
export function paginateBlocks(
  blockHeights: readonly number[],
  focusedRow: number,
  room: number,
): PageWindow {
  if (blockHeights.length === 0) {
    return { fits: true, start: 0, end: 0, limit: room, overflow: false, above: 0, below: 0 };
  }
  const total = blockHeights.reduce((sum, height) => sum + height, 0);
  if (total <= room) {
    return {
      fits: true,
      start: 0,
      end: blockHeights.length,
      limit: room,
      overflow: false,
      above: 0,
      below: 0,
    };
  }
  const limit = Math.max(1, room - 1);
  const target = Math.max(0, Math.min(focusedRow, blockHeights.length - 1));
  // Choose pages independent of the pointer so a press cannot move its click target.
  let start = 0;
  let end = 0;
  let used = 0;
  while (end <= target) {
    start = end;
    used = blockHeights[end++]!;
    while (end < blockHeights.length && used + blockHeights[end]! <= limit) {
      used += blockHeights[end++]!;
    }
  }
  return {
    fits: false,
    start,
    end,
    limit,
    overflow: used > limit,
    above: start,
    below: blockHeights.length - end,
  };
}

/** Decide whether review summaries fit spaced, fit compact, or need scrolling. */
export function sliceReview(
  spacedLength: number,
  compactLength: number,
  offset: number,
  room: number,
): ReviewSlice {
  if (spacedLength <= room) return { mode: "spaced", maxOffset: 0 };
  if (compactLength <= room) return { mode: "compact", maxOffset: 0 };
  const limit = Math.max(1, room - 1);
  const maxOffset = Math.max(0, spacedLength - limit);
  const start = Math.min(Math.max(0, offset), maxOffset);
  return { mode: "scrolled", start, end: start + limit, maxOffset, total: spacedLength };
}

/** Translate frame-relative mouse coordinates to body-relative coordinates. */
export function bodyCoords(eventX: number, eventY: number): { x: number; row: number } {
  return { x: eventX - captionFrameLayout.x, row: eventY - captionFrameLayout.y };
}

/** Return the item hit at body `(x, row)` when `x` is over the row's own text. */
export function hitAt(
  hits: ReadonlyMap<number, HitEntry>,
  x: number,
  row: number,
): Item | undefined {
  const hit = hits.get(row);
  return hit && x < hit.to ? hit.item : undefined;
}

/** Parse a `step:<n>` caption hit id into its tab index. */
export function captionHitStep(hit: string | undefined): number | undefined {
  if (!hit?.startsWith("step:")) return undefined;
  const index = Number(hit.slice(5));
  return Number.isInteger(index) && index >= 0 ? index : undefined;
}

/** Parse a `key:<n>` footer hit id into its button index. */
export function footerHitIndex(hit: string | undefined): number | undefined {
  if (!hit?.startsWith("key:")) return undefined;
  const index = Number(hit.slice(4));
  return Number.isInteger(index) && index >= 0 ? index : undefined;
}

/** Determine which scrollable region a mouse wheel event targets. */
export function wheelTarget(
  x: number,
  row: number,
  previewCells: PreviewBounds | undefined,
  previewMax: number,
  questionRows: RowRange,
  questionMaxOffset: number,
): "preview" | "question" | "list" {
  // A pane with nothing to scroll is not a scroll target: the wheel keeps
  // doing what it does everywhere else.
  if (
    previewMax > 0 &&
    previewCells &&
    row >= previewCells.top &&
    row < previewCells.bottom &&
    x >= previewCells.left
  ) {
    return "preview";
  }
  if (row >= questionRows.start && row < questionRows.end && questionMaxOffset > 0) {
    return "question";
  }
  return "list";
}

/** Compute the x column inside an active `Input` field for a body-relative click x. */
export function editInputX(field: EditField, rowIndex: number, x: number): number {
  // `x` counts from the frame's inset, which the pointer column stands in.
  const prefix =
    cellWidth(field === "note" ? CARD_INSET + NOTE_LABEL : writeInLead(rowIndex)) - INSET;
  return Math.max(0, x - prefix);
}
