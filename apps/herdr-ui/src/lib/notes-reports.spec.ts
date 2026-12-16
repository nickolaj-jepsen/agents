import { expect, test } from "vitest";
import { cutOf, layoutOf, linesOf } from "../mods/notes/lists/fit.pure.js";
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

// The estimate is from Geist's own character widths, by whole words (`lists/fit.pure.js`).
const SUMMARY =
  "The acting agent should read the handoff before the plan, then run the check that the plan names and stop at the first red result.";
const INSIDE = 296;

test("a two-line summary is cut where its second line is full, not well before it", () => {
  const text =
    "The acting agent should read the handoff, then the plan, then run the check we named.";
  expect(text.length).toBeGreaterThan(76); // the old cut, by characters, fell inside it
  expect(cutOf(text, INSIDE, 12, 2)).toBe(text);
  expect(linesOf(text, INSIDE, 12, 3)).toBe(2);
  const cut = cutOf(SUMMARY, INSIDE, 12, 2);
  expect(cut.endsWith("…")).toBe(true);
  expect(cut.length).toBeGreaterThan(70);
  // Only whole words are kept, and what is kept takes no more than two lines.
  expect(SUMMARY.startsWith(cut.slice(0, -1))).toBe(true);
  expect(SUMMARY[cut.length - 1]).toBe(" ");
  expect(linesOf(cut, INSIDE, 12, 3)).toBeLessThanOrEqual(2);
});

test("a word longer than a line, or a path without spaces, still ends inside its rows", () => {
  const path = "/home/someone/projects/harbour/office/tide-tables/2027/season/archive/readme.md";
  const one = cutOf(path.repeat(3), INSIDE, 15, 2, true);
  expect(one.endsWith("…")).toBe(true);
  expect(linesOf(one, INSIDE, 15, 3, true)).toBeLessThanOrEqual(2);
  const word = "x".repeat(200);
  expect(linesOf(word, INSIDE, 12, 9)).toBeGreaterThan(2);
  expect(linesOf(cutOf(word, INSIDE, 12, 2), INSIDE, 12, 3)).toBeLessThanOrEqual(2);
  // A short word before a long one keeps to its own line.
  const mixed = cutOf(`Tide ${path}`, INSIDE, 15, 2, true);
  expect(linesOf(mixed, INSIDE, 15, 3, true)).toBeLessThanOrEqual(2);
});

test("a wide letter takes more than a narrow one, and bold more than regular", () => {
  // 60 of each in a width where "i" fits on one line and "W" on several.
  expect(linesOf("i".repeat(60), INSIDE, 12, 9)).toBe(1);
  expect(linesOf("W".repeat(60), INSIDE, 12, 9)).toBeGreaterThan(2);
  const line = "m".repeat(20);
  expect(linesOf(line, 250, 14, 9)).toBe(1);
  expect(linesOf(line, 250, 14, 9, true)).toBe(2);
});

test("a report row cuts its summary by lines and its title by the bold font", () => {
  const row = reportRow(
    { path: "reports/x.md", name: "x.md" },
    { title: "T", lead: SUMMARY },
    undefined,
    "3 min",
    WIDTH,
  );
  expect(row.lead?.endsWith("…")).toBe(true);
  expect(row.lead?.length).toBeGreaterThan(70);
});

test("a row's layout is worked out once per text and width, and again at another width", () => {
  const words =
    "a long title that takes more than two lines in a narrow panel, said slowly ".repeat(3);
  const first = layoutOf(words, 250, 14, 2, true);
  expect(layoutOf(words, 250, 14, 2, true)).toBe(first);
  expect(first.text.endsWith("…")).toBe(true);
  expect(first.lines).toBe(2);
  const wider = layoutOf(words, 900, 14, 2, true);
  expect(wider).not.toBe(first);
  expect(wider.text.length).toBeGreaterThan(first.text.length);
});
