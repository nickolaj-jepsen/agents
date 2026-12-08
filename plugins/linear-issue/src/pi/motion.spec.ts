import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SPINNER_MARKS, SPINNER_MS, paintLines, spinnerFrame } from "@agents/kit-core/paint/pi.ts";
import { line, span } from "@agents/kit-core/lines.ts";
import { notice } from "@agents/kit-notice/terminal.ts";
import { sheet } from "@agents/kit-sheet/terminal.ts";
import { motion } from "./motion.ts";

const theme = { fg: (_c: string, t: string) => t, bold: (t: string) => t } as never;

describe("the pending mark in pi", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const row = () =>
    notice({ text: "Writing the issue", width: 40, status: "pending", isMoving: true });
  const drawn = () =>
    paintLines(theme, row(), 40, { frame: spinnerFrame(Date.now()) }).lines[0]!.trim();

  test("changes between two ticks of the timer, which redraws each", () => {
    const redraw = vi.fn();
    const m = motion(redraw);
    m.sync(true);
    const first = drawn();
    vi.advanceTimersByTime(SPINNER_MS);
    expect(redraw).toHaveBeenCalledTimes(1);
    const second = drawn();
    expect(second).not.toBe(first);
    expect(SPINNER_MARKS).toContain(first[0]);
    expect(first.slice(1)).toBe(" Writing the issue");
    m.sync(false);
  });

  test("sits in the cells ahead of its words inside a sheet's edges, and keeps the width", () => {
    const l = sheet({ width: 40, title: "t", close: {} as never, body: row(), foot: "edge" });
    const out = paintLines(theme, l, 40, { frame: 0 }).lines[2]!;
    expect(out).toBe(`│ ${SPINNER_MARKS[0]} Writing the issue${" ".repeat(19)} │`);
  });

  test("is quiet words when the caller gives no frame", () => {
    expect(paintLines(theme, row(), 40).lines[0]!.trim()).toBe("Writing the issue");
    expect(paintLines(theme, [line([span("x")])], 10, { frame: 3 }).lines[0]!.trim()).toBe("x");
  });

  test("starts once, and is cleared when the work settles or is discarded", () => {
    const redraw = vi.fn();
    const m = motion(redraw);
    m.sync(true);
    m.sync(true);
    vi.advanceTimersByTime(SPINNER_MS * 3);
    expect(redraw).toHaveBeenCalledTimes(3);
    m.sync(false);
    expect(m.isRunning).toBe(false);
    vi.advanceTimersByTime(SPINNER_MS * 3);
    expect(redraw).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });
});
