/**
 * `settle` waits for a still screen, and the scenario's masks say what is not a change: a spinner
 * glyph under a mask is still, one the masks don't cover keeps the screen moving until `max`.
 */
import { expect, it } from "vitest";
import { Session } from "./session.ts";
import type { Cell, Grid, Term } from "./term.ts";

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

/** A terminal whose one row alternates between two frames at every read. */
function spinning(frames: [string, string]) {
  let n = 0;
  const frame = () => frames[n++ % 2]!;
  const term = {
    text: async () => frame(),
    grid: async (): Promise<Grid> => [[...frame()].map(cell)],
  };
  return new Session(term as unknown as Term, "pi", "/nowhere", false);
}

const took = async (s: Session) => {
  const start = Date.now();
  await s.settle(150, 1500);
  return Date.now() - start;
};

it("counts a change inside masked text as a still screen", async () => {
  const s = spinning(["⠋ Reading", "⠙ Reading"]);
  s.masks = [{ pattern: /[⠀-⣿](?= Reading)/, with: "⠋" }];
  expect(await took(s)).toBeLessThan(800);
});

it("keeps waiting while text outside the masks changes", async () => {
  const s = spinning(["⠋ Reading", "⠙ Reading"]);
  s.masks = [{ pattern: /nothing here/ }];
  expect(await took(s)).toBeGreaterThanOrEqual(1500);
});

it("waits for max with no masks at all", async () => {
  const s = spinning(["a", "b"]);
  expect(await took(s)).toBeGreaterThanOrEqual(1500);
});
