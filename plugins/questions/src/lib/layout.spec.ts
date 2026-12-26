import { describe, expect, it } from "vitest";
import { tokens } from "@agents/kit-core/tokens.ts";
import { captionFrameLayout } from "@agents/kit-frame/contract.ts";
import {
  bodyCoords,
  captionHitStep,
  computeFrameLayout,
  editInputX,
  footerHitIndex,
  GAP,
  hitAt,
  letter,
  MAX_ROWS,
  MIN_WIDTH,
  paginateBlocks,
  RESERVED_ROWS,
  sliceReview,
  sliceWindow,
  wheelTarget,
  writeInLead,
  type HitEntry,
} from "./layout.ts";

describe("computeFrameLayout", () => {
  it("returns null below MIN_WIDTH and switches to split mode at splitFrom with preview", () => {
    expect(computeFrameLayout(MIN_WIDTH - 1, 32, false)).toBeNull();

    const narrow = computeFrameLayout(MIN_WIDTH, 32, true)!;
    expect(narrow.split).toBe(false);
    expect(narrow.inner).toBe(MIN_WIDTH - 2 * captionFrameLayout.x);
    expect(narrow.choiceWidth).toBe(narrow.inner);

    const beforeSplit = computeFrameLayout(tokens.splitFrom - 1, 32, true)!;
    expect(beforeSplit.split).toBe(false);

    const split = computeFrameLayout(tokens.splitFrom, 32, true)!;
    expect(split.split).toBe(true);
    expect(split.choiceWidth).toBe(Math.floor((split.inner - GAP.length) * tokens.splitRatio));

    const wideNoPreview = computeFrameLayout(200, 60, false)!;
    expect(wideNoPreview.split).toBe(false);
    expect(wideNoPreview.inner).toBe(tokens.prose);
    expect(wideNoPreview.budget).toBe(MAX_ROWS - captionFrameLayout.chrome);

    const shortTerminal = computeFrameLayout(80, RESERVED_ROWS + 2, false)!;
    expect(shortTerminal.budget).toBe(9);
  });
});

describe("sliceWindow, paginateBlocks, and sliceReview", () => {
  it("clamps window offsets cleanly", () => {
    expect(sliceWindow(10, -3, 4)).toEqual({ start: 0, end: 4, maxOffset: 6 });
    expect(sliceWindow(10, 99, 4)).toEqual({ start: 6, end: 10, maxOffset: 6 });
    expect(sliceWindow(3, 2, 5)).toEqual({ start: 0, end: 3, maxOffset: 0 });
  });

  it("paginates blocks into stable pages and marks single-block overflow", () => {
    expect(paginateBlocks([], 0, 5)).toEqual({
      fits: true,
      start: 0,
      end: 0,
      limit: 5,
      overflow: false,
      above: 0,
      below: 0,
    });
    expect(paginateBlocks([2, 2, 1], 1, 5)).toEqual({
      fits: true,
      start: 0,
      end: 3,
      limit: 5,
      overflow: false,
      above: 0,
      below: 0,
    });

    // Room 5 -> limit 4 rows + 1 indicator row.
    // Page 0: blocks 0, 1 (2 + 2 = 4). Page 1: blocks 2, 3 (2 + 2 = 4). Page 2: block 4 (1).
    expect(paginateBlocks([2, 2, 2, 2, 1], 0, 5)).toEqual({
      fits: false,
      start: 0,
      end: 2,
      limit: 4,
      overflow: false,
      above: 0,
      below: 3,
    });
    expect(paginateBlocks([2, 2, 2, 2, 1], 1, 5)).toEqual({
      fits: false,
      start: 0,
      end: 2,
      limit: 4,
      overflow: false,
      above: 0,
      below: 3,
    });
    expect(paginateBlocks([2, 2, 2, 2, 1], 2, 5)).toEqual({
      fits: false,
      start: 2,
      end: 4,
      limit: 4,
      overflow: false,
      above: 2,
      below: 1,
    });
    expect(paginateBlocks([2, 2, 2, 2, 1], 99, 5)).toEqual({
      fits: false,
      start: 4,
      end: 5,
      limit: 4,
      overflow: false,
      above: 4,
      below: 0,
    });

    // A single tall block overflows limit=3.
    expect(paginateBlocks([5, 1], 0, 4)).toEqual({
      fits: false,
      start: 0,
      end: 1,
      limit: 3,
      overflow: true,
      above: 0,
      below: 1,
    });
  });

  it("picks spaced, compact, or scrolled review layout", () => {
    expect(sliceReview(8, 6, 0, 10)).toEqual({ mode: "spaced", maxOffset: 0 });
    expect(sliceReview(12, 9, 0, 10)).toEqual({ mode: "compact", maxOffset: 0 });
    expect(sliceReview(15, 12, 10, 6)).toEqual({
      mode: "scrolled",
      start: 10,
      end: 15,
      maxOffset: 10,
      total: 15,
    });
    expect(sliceReview(15, 12, 3, 6)).toEqual({
      mode: "scrolled",
      start: 3,
      end: 8,
      maxOffset: 10,
      total: 15,
    });
  });
});

describe("mouse, hit-testing, and text helpers", () => {
  it("formats choice letters and write-in leads", () => {
    expect(letter(0)).toBe("A");
    expect(letter(4)).toBe("E");
    expect(writeInLead(2)).toBe(`${GAP}C › `);
  });

  it("maps body coordinates, hit spans, caption steps, and footer buttons", () => {
    expect(bodyCoords(5, 4)).toEqual({
      x: 5 - captionFrameLayout.x,
      row: 4 - captionFrameLayout.y,
    });
    const hits = new Map<number, HitEntry>([[2, { item: { kind: "option", index: 1 }, to: 12 }]]);
    expect(hitAt(hits, 11, 2)).toEqual({ kind: "option", index: 1 });
    expect(hitAt(hits, 12, 2)).toBeUndefined();
    expect(hitAt(hits, 0, 3)).toBeUndefined();

    expect(captionHitStep("step:0")).toBe(0);
    expect(captionHitStep("step:2")).toBe(2);
    expect(captionHitStep("step:-1")).toBeUndefined();
    expect(captionHitStep("frame:close")).toBeUndefined();

    expect(footerHitIndex("key:0")).toBe(0);
    expect(footerHitIndex("key:1")).toBe(1);
    expect(footerHitIndex("key:bad")).toBeUndefined();
    expect(footerHitIndex(undefined)).toBeUndefined();
  });

  it("routes wheel events to preview, question heading, or list", () => {
    const preview = { top: 3, bottom: 10, left: 40 };
    const questionRows = { start: 0, end: 2 };
    expect(wheelTarget(42, 5, preview, 4, questionRows, 2)).toBe("preview");
    expect(wheelTarget(42, 5, preview, 0, questionRows, 2)).toBe("list");
    expect(wheelTarget(10, 1, preview, 4, questionRows, 2)).toBe("question");
    expect(wheelTarget(10, 1, preview, 4, questionRows, 0)).toBe("list");
    expect(wheelTarget(10, 5, preview, 4, questionRows, 2)).toBe("list");
  });

  it("computes clamped x offset inside write-in and note inputs", () => {
    // writeInLead(2) is "  C › " (6 cells), minus INSET (2) => prefix 4.
    expect(editInputX("answer", 2, 10)).toBe(6);
    expect(editInputX("answer", 2, 1)).toBe(0);
    // CARD_INSET + "Note: " (8 cells), minus INSET (2) => prefix 6.
    expect(editInputX("note", 3, 10)).toBe(4);
    expect(editInputX("note", 3, 2)).toBe(0);
  });
});
