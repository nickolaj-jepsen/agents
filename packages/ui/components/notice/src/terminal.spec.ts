import { describe, expect, test } from "vitest";
import { span, textOf, widthOf } from "@agents/kit-core/lines.ts";
import { notice } from "./terminal.ts";

describe("a pending notice that moves", () => {
  test("holds a spinner slot labelled with its words, and quiet words beside it", () => {
    const [row, ...more] = notice({
      text: "Writing the issue",
      width: 30,
      status: "pending",
      isMoving: true,
    });
    expect(more).toEqual([]);
    expect(row?.slot).toEqual({ kind: "spinner", label: "Writing the issue" });
    expect(textOf(row!)).toBe("  Writing the issue");
    expect(row?.spans[1]?.role).toBe("dim");
  });

  test("is no wider than its room, mark and all, and labels the spinner with the words drawn", () => {
    const [row] = notice({ text: "x".repeat(60), width: 40, status: "pending", isMoving: true });
    expect(widthOf(row!)).toBe(40);
    expect(textOf(row!)).toBe(`  ${"x".repeat(37)}…`);
    expect(row?.slot).toEqual({ kind: "spinner", label: `${"x".repeat(37)}…` });
    const [spans] = notice({
      text: [span("Writing ", { role: "dim" }), span("the issue ".repeat(8))],
      width: 20,
      status: "pending",
      isMoving: true,
    });
    expect(widthOf(spans!)).toBeLessThanOrEqual(20);
    expect(spans?.slot).toMatchObject({ label: textOf(spans!).slice(2) });
  });

  test("stays still words unless it asks to move, and only while pending", () => {
    expect(notice({ text: "a", width: 30, status: "pending" })[0]?.slot).toBeUndefined();
    expect(
      notice({ text: "a", width: 30, status: "error", isMoving: true })[0]?.slot,
    ).toBeUndefined();
  });
});

describe("a notice of spans", () => {
  const spans = [
    span("a dim lead ", { role: "dim" }),
    span("word", { bold: true }),
    span(" and the rest"),
  ];

  test("keeps each span's style and gives the others the status's role", () => {
    const [row] = notice({ text: spans, width: 80, status: "warning" });
    expect(row?.spans.map((s) => [s.text, s.role, s.bold])).toEqual([
      ["a dim lead ", "dim", undefined],
      ["word", "warning", true],
      [" and the rest", "warning", undefined],
    ]);
  });

  test("is cut to one row with an ellipsis, or wraps whole", () => {
    expect(notice({ text: spans, width: 12, status: "dim" })).toHaveLength(1);
    expect(textOf(notice({ text: spans, width: 12, status: "dim" })[0]!).endsWith("…")).toBe(true);
    const wrapped = notice({ text: spans, width: 12, status: "dim", isWrapped: true });
    expect(wrapped.length).toBeGreaterThan(1);
    for (const l of wrapped) expect(widthOf(l)).toBeLessThanOrEqual(12);
  });
});
