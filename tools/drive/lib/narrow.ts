/**
 * What a screen must still hold at the narrow size, where no snapshot is committed: its rules and
 * frame edges run the full width they are given. A rule drawn for a width the pane no longer has
 * wraps or stops short, and a row too long for its frame pushes the frame's edge off it; both show
 * here without a stored screen to compare with.
 */
import type { Grid } from "./term.ts";

/** A rule: three or more in a row, so a lone dash between two words is not one. */
const RULE = /[─━═]{3,}/;
/** A table's joints. Its rules end where its columns do, not at the region's edge. */
const TABLE = /[┼├┤┬┴┌┐└┘]/;

const blank = (c: string | undefined) => c === undefined || c === " " || c === "";

/** The first and last column a row draws in; a wide character's second column counts as drawn. */
function span(row: string[]): { first: number; last: number } | undefined {
  const first = row.findIndex((c) => !blank(c));
  if (first < 0) return undefined;
  let last = row.length - 1;
  while (blank(row[last]) && !(row[last] === "" && !blank(row[last - 1]))) last--;
  return { first, last };
}

/**
 * What is wrong with the rules and frame edges of a region's cells, one line each; none when they
 * hold. `rows` is the region cropped: a cell is its character, `""` after a wide one.
 *
 * - A frame's top edge (`╭`) closes on its row (`╮`), each row under it that has the left side has
 *   the right one, and its bottom edge (`╰`) closes (`╯`).
 * - A row with a rule reaches as near the right edge as it starts from the left one: within the
 *   frame's sides when it has both, else within the region. Set in further on the left is nesting
 *   (a field's own rule under its label), which the house rules allow.
 */
export function ruleFaults(rows: string[][]): string[] {
  const faults: string[] = [];
  const text = (y: number) => (rows[y] ?? []).join("").trimEnd();
  const fault = (y: number, what: string) => faults.push(`row ${y + 1} ${what}: ${text(y)}`);
  for (const [y, row] of rows.entries()) {
    for (const [x, c] of row.entries()) {
      if (c !== "╭") continue;
      const right = row.indexOf("╮", x + 1);
      const next = row.indexOf("╭", x + 1);
      if (right < 0 || (next >= 0 && next < right)) {
        fault(y, "has a frame's top edge that does not close");
        continue;
      }
      for (let j = y + 1; j < rows.length; j++) {
        const side = rows[j]?.[x];
        if (side === "│") {
          if (rows[j]?.[right] !== "│") fault(j, "has lost its frame's right side");
        } else {
          if (side === "╰" && rows[j]?.[right] !== "╯")
            fault(j, "has a frame's bottom edge that does not close");
          break;
        }
      }
    }
    const line = row.join("");
    if (!RULE.test(line) || TABLE.test(line) || /[╭╰]/.test(line)) continue;
    let s = span(row);
    if (!s) continue;
    let width = row.length;
    let left = 0;
    // Inside a frame, the frame's sides are what the rule is measured against.
    if (row[s.first] === "│" && row[s.last] === "│" && s.last > s.first) {
      left = s.first + 1;
      width = s.last - s.first - 1;
      s = span(row.slice(left, s.last));
      if (!s) continue;
    }
    const short = width - 1 - s.last;
    if (short > s.first) fault(y, `has a rule that stops ${short} short of the right edge`);
  }
  return faults;
}

/** `ruleFaults` of a cropped grid. */
export const gridRuleFaults = (grid: Grid) => ruleFaults(grid.map((row) => row.map((c) => c.char)));
