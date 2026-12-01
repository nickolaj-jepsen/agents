/**
 * The narrow check has no stored screen to compare with, so these are the breaks it has to name on
 * its own, and the layouts it has to leave alone.
 */
import { expect, it } from "vitest";
import { ruleFaults } from "./narrow.ts";

const cells = (...rows: string[]) => {
  const width = Math.max(...rows.map((row) => row.length));
  return rows.map((row) => [...row.padEnd(width)]);
};

it("holds for a frame, a caption rule and a rule nested under a field", () => {
  expect(
    ruleFaults(
      cells(
        "╭──────────────────────✕─╮",
        "│ ─ Title ──── Close × ─ │",
        "│ Body                   │",
        "│     ────────────────── │",
        "╰────────────────────────╯",
      ),
    ),
  ).toEqual([]);
});

it("names a rule drawn for another width: one that stops short, and one that wrapped", () => {
  expect(ruleFaults(cells("─ Title ──────────          ", "body                        "))).toEqual(
    ["row 1 has a rule that stops 10 short of the right edge: ─ Title ──────────"],
  );
  expect(ruleFaults(cells("─ Title ────────────", "──────              "))).toEqual([
    "row 2 has a rule that stops 14 short of the right edge: ──────",
  ]);
});

it("names a frame whose edge a long row pushed off", () => {
  expect(
    ruleFaults(cells("╭──────────╮", "│ fits     │", "│ too long for", "╰──────────╯")),
  ).toEqual(["row 3 has lost its frame's right side: │ too long for"]);
  expect(ruleFaults(cells("╭──────────", "│ body     "))).toEqual([
    "row 1 has a frame's top edge that does not close: ╭──────────",
  ]);
});

it("leaves a table's rules alone: they end where its columns do", () => {
  expect(ruleFaults(cells("├─────┼─────┤       ", "└─────┴─────┘       "))).toEqual([]);
});
