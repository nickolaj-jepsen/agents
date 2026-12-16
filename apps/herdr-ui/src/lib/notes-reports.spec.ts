import { expect, test } from "vitest";
import { cutOf, linesOf } from "../mods/notes/lists/fit.pure.js";
import { reportRow, reportSize } from "../mods/notes/lists/reports.pure.js";

// The Reports list's rows have a fixed size in a virtual list, so what a title takes is known
// before it is drawn. Fixtures are invented.

const SHORT = "Tide tables";
const LONG = "Why the harbour office should publish its tide tables a week ahead of the season";
const WIDTH = 332;

test("a title takes one line, or two, and never more", () => {
  expect(linesOf(SHORT, WIDTH, 15, 2)).toBe(1);
  expect(linesOf(LONG, WIDTH, 15, 2)).toBe(2);
  expect(linesOf(LONG.repeat(3), WIDTH, 15, 2)).toBe(2);
  expect(linesOf("", WIDTH, 15, 2)).toBe(1);
  // A wider panel takes the same title in fewer lines.
  expect(linesOf(LONG, 900, 15, 2)).toBe(1);
});

test("a text longer than its lines is cut with an ellipsis, and a short one is kept whole", () => {
  expect(cutOf(SHORT, WIDTH, 15, 2)).toBe(SHORT);
  const cut = cutOf(LONG.repeat(3), WIDTH, 15, 2);
  expect(cut.endsWith("…")).toBe(true);
  expect(linesOf(cut, WIDTH, 15, 3)).toBeLessThanOrEqual(2);
});

test("a report row's size follows its title's lines and its summary, so that rows neither overlap nor leave a hole", () => {
  const row = (title: string, lead?: string) =>
    reportRow({ path: "reports/x.md", name: "x.md" }, { title, lead }, undefined, "3 min", WIDTH);
  const one = reportSize(row(SHORT), WIDTH);
  const two = reportSize(row(LONG), WIDTH);
  const withLead = reportSize(row(SHORT, "A summary of the report in a sentence or two."), WIDTH);
  expect(two).toBeGreaterThan(one);
  expect(withLead).toBeGreaterThan(one);
  // The row says how many lines its title takes, and the size is a whole number of pixels.
  expect(row(LONG).titleLines).toBe(2);
  expect(row(SHORT).titleLines).toBe(1);
  expect([one, two, withLead].every(Number.isInteger)).toBe(true);
});
