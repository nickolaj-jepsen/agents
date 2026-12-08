/**
 * The masks a snapshot is read through: what changes from one run to the next becomes a
 * placeholder of the same width, so the snapshot holds whenever it is taken.
 */
import { expect, it } from "vitest";
import { applyMasks, builtinMasks, gridLines } from "./screen.ts";
import type { Cell, Grid } from "./term.ts";

const cell = (char: string): Cell => ({
  char,
  fg: "default",
  bg: "default",
  bold: false,
  dim: false,
  italic: false,
  inverse: false,
  strike: false,
  invisible: false,
  blink: false,
  underline_style: "none",
});
const grid = (...lines: string[]): Grid => lines.map((line) => [...line].map(cell));
const masked = (...lines: string[]) => gridLines(applyMasks(grid(...lines), builtinMasks()));

it("masks a twelve-hour clock with its half of the day, so morning and evening read alike", () => {
  const morning = masked("          08:47 AM claude-sonnet-5-5");
  expect(morning).toEqual(masked("          11:04 PM claude-sonnet-5-5"));
  expect(morning).toEqual(["          <time>   claude-sonnet-5-5"]);
});

it("masks a bare clock in place, keeping the columns after it", () => {
  expect(masked("at 23:59:01 done")).toEqual(["at <time>   done"]);
});
