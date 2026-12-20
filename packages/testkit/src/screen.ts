/**
 * Where a scenario looks on the screen: text patterns, the region a snapshot crops to, and the
 * helpers that read a grid of cells.
 */
import type { Cell, Grid } from "./session.ts";

export type Pattern = string | RegExp;
export type Rect = { x: number; y: number; w: number; h: number };

/** Finds the plugin's surface on the screen, or says it is not there. */
export type Region = (grid: Grid) => Rect | undefined;

/**
 * A volatile value. `with` is what it becomes, fitted to the cells it covered; `$1` to `$9` in it
 * are the pattern's groups.
 */
export type Mask = { pattern: RegExp; with?: string };

export type Row = { text: string; at: number[] };

/** A row as one string, with where each of its cells starts: a wide character's second cell has no text. */
export function rowText(row: Cell[]): Row {
  let text = "";
  const at: number[] = [];
  for (const cell of row) {
    at.push(text.length);
    text += cell.char === "" ? "" : cell.char;
  }
  return { text, at };
}

export const gridLines = (grid: Grid) => grid.map((row) => rowText(row).text.trimEnd());

export const matches = (text: string, pat: Pattern) =>
  typeof pat === "string" ? text.includes(pat) : pat.test(text);

/** Where `pat` first shows on screen, as the cell range of that row, or one per match with `all`. */
export function findText(
  grid: Grid,
  pat: Pattern,
  all = false,
): { x: number; y: number; w: number }[] {
  const found: { x: number; y: number; w: number }[] = [];
  const re =
    typeof pat === "string"
      ? new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")
      : new RegExp(pat.source, pat.flags.includes("g") ? pat.flags : pat.flags + "g");
  grid.forEach((cells, y) => {
    const { text, at } = rowText(cells);
    for (const m of text.matchAll(re)) {
      if (m[0] === "") continue;
      const start = m.index ?? 0;
      const x = at.findIndex((a, i) => a >= start && (cells[i]?.char ?? "") !== "");
      let end = at.findIndex((a) => a >= start + m[0].length);
      if (end === -1) end = cells.length;
      if (x >= 0) found.push({ x, y, w: Math.max(1, end - x) });
    }
  });
  return all ? found : found.slice(0, 1);
}

// ---- regions

const TOP_LEFT = "╭┌┏╔";
const TOP_RIGHT = "╮┐┓╗";
const BOTTOM_LEFT = "╰└┗╚";
const BOTTOM_RIGHT = "╯┘┛╝";

const ch = (grid: Grid, y: number, x: number) => grid[y]?.[x]?.char ?? "";

/** Every bordered box on the screen, top to bottom. */
function boxes(grid: Grid): Rect[] {
  const out: Rect[] = [];
  const cols = grid[0]?.length ?? 0;
  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < cols; x++) {
      if (!TOP_LEFT.includes(ch(grid, y, x)) || ch(grid, y, x) === "") continue;
      let right = -1;
      for (let i = x + 1; i < cols; i++) {
        const c = ch(grid, y, i);
        if (TOP_LEFT.includes(c) && c !== "") break;
        if (TOP_RIGHT.includes(c) && c !== "") {
          right = i;
          break;
        }
      }
      if (right < 0) continue;
      for (let j = y + 1; j < grid.length; j++) {
        const l = ch(grid, j, x);
        if (l !== "" && BOTTOM_LEFT.includes(l)) {
          if (BOTTOM_RIGHT.includes(ch(grid, j, right)) && ch(grid, j, right) !== "")
            out.push({ x, y, w: right - x + 1, h: j - y + 1 });
          break;
        }
      }
    }
  }
  return out;
}

const within = (grid: Grid, r: Rect) =>
  grid
    .slice(r.y, r.y + r.h)
    .map((row) => rowText(row.slice(r.x, r.x + r.w)).text)
    .join("\n");

export const region = {
  /** The whole screen. */
  full: ((grid) => ({ x: 0, y: 0, w: grid[0]?.length ?? 0, h: grid.length })) as Region,

  rect:
    (x: number, y: number, w: number, h: number): Region =>
    () => ({ x, y, w, h }),

  /** The bordered box (`╭─╮ ╰─╯`); with `contains`, the first whose text has it. */
  box:
    (contains?: Pattern): Region =>
    (grid) =>
      boxes(grid).find((b) => contains === undefined || matches(within(grid, b), contains)),

  /**
   * A box with no bottom edge, standing on something: its top edge (`╭─╮`), the rows both its
   * sides run down, and the row they stop on, which shows what it stands on.
   */
  standing: ((grid) => {
    const cols = grid[0]?.length ?? 0;
    for (let y = 0; y < grid.length; y++)
      for (let x = 0; x < cols; x++) {
        if (ch(grid, y, x) === "" || !TOP_LEFT.includes(ch(grid, y, x))) continue;
        let right = x + 1;
        while (
          right < cols &&
          (ch(grid, y, right) === "" || !TOP_RIGHT.includes(ch(grid, y, right)))
        )
          right++;
        if (right >= cols) continue;
        let h = 1;
        while (ch(grid, y + h, x) === "│" && ch(grid, y + h, right) === "│") h++;
        // A closed box has its corners there: `box` finds that one.
        if (h < 2 || BOTTOM_LEFT.includes(ch(grid, y + h, x) || " ")) continue;
        return { x, y, w: right - x + 1, h: Math.min(grid.length - y, h + 1) };
      }
    return undefined;
  }) as Region,

  /** Claude's pane docked as a column on the right: left-edged by a `│` that runs down from the top row. */
  sidebar: ((grid) => {
    const cols = grid[0]?.length ?? 0;
    for (let x = 0; x < cols; x++) {
      if (ch(grid, 0, x) !== "│") continue;
      let h = 0;
      while (h < grid.length && ch(grid, h, x) === "│") h++;
      if (h >= grid.length / 2) return { x, y: 0, w: cols - x, h };
    }
    return undefined;
  }) as Region,

  /** A sidebar docked on the right, located by a close marker on its caption rule down its `│` divider. */
  piSidebar:
    (closePattern: Pattern): Region =>
    (grid) => {
      const [close] = findText(grid, closePattern);
      if (!close) return undefined;
      const cols = grid[0]?.length ?? 0;
      let x = close.x;
      while (x > 0 && ch(grid, close.y, x) !== "│") x--;
      if (ch(grid, close.y, x) !== "│") return undefined;
      let end = close.y;
      while (ch(grid, end + 1, x) === "│") end++;
      return { x, y: close.y, w: cols - x, h: end - close.y + 1 };
    },

  /** Whole-width rows from the first one matching `from` to the first at or below it matching `to` (default: the last row). */
  rows:
    (from: Pattern, to?: Pattern): Region =>
    (grid) => {
      const lines = gridLines(grid);
      const top = lines.findIndex((l) => matches(l, from));
      if (top < 0) return undefined;
      let bottom = lines.length - 1;
      if (to !== undefined) {
        const rel = lines.slice(top).findIndex((l) => matches(l, to));
        if (rel < 0) return undefined;
        bottom = top + rel;
      }
      return { x: 0, y: top, w: grid[0]?.length ?? 0, h: bottom - top + 1 };
    },

  /** The first region that is on screen. */
  any:
    (...candidates: Region[]): Region =>
    (grid) => {
      for (const c of candidates) {
        const r = c(grid);
        if (r) return r;
      }
      return undefined;
    },
};
