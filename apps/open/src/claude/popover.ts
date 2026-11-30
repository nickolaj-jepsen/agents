/**
 * The checkout's menu as a popover: the folder menu floating over the transcript, just above the
 * prompt, instead of taking a pane.
 *
 * The room comes from the engine's `BesidePrompt` cell (`beside.ts`): the columns a floating Box
 * may reach in from the terminal's right edge, and the rows above the top of what is stacked on
 * the prompt. A cell of width 0 always fits and takes no room, so the popover is drawn from an
 * empty one — a plugin beside this one, spellfix's typo count say, keeps every column it asked for.
 *
 * The sheet itself is the shared one (`@agents/kit-sheet/popover.ts`), its rows the pane's own list
 * (`lib/screen.ts`), and every row a click target. The prompt keeps the keyboard throughout, so the
 * rows carry no digit keys — typing in the draft must never press a menu — and the draft is never
 * touched: a click runs its row, and the popover closes on that or on Close.
 */
import { closeHit } from "@agents/kit-frame/contract.ts";
import { cellWidth, line, span, type Line } from "@agents/kit-core/lines.ts";
import type { List } from "@agents/kit-list/contract.ts";
import { list, listRows as wholeRows, listTopMax } from "@agents/kit-list/terminal.ts";
import { emptyState } from "@agents/kit-notice/terminal.ts";
import { sheetRoom } from "@agents/kit-sheet/contract.ts";
import { popoverLines, popoverSize } from "@agents/kit-sheet/popover.ts";
import type { Menu } from "../lib/menus.ts";
import { menuRows, WAITING } from "../lib/screen.ts";

/** What a `BesidePrompt` cell is given to float in: the engine's own figures for it. */
export type FloatRoom = {
  /** Columns a floating Box may reach, in from the terminal's right edge. */
  columns: number;
  /** Rows it may reach above the top of what is stacked on the prompt. */
  rows: number;
};

/**
 * The narrowest a popover is drawn, and the fewest rows it is drawn in: less than this and the
 * menu takes the pane instead, which is where it goes on a terminal with no cell at all.
 */
export const MIN_COLUMNS = 24;
export const MIN_ROWS = 5;

/** Rows the popover takes besides its body: the two edges, and the row that closes it. */
const CHROME = 3;

/** The one control the popover adds: Close, taken as a row's own press is (`closeOf`). */
export const CLOSE = closeHit("close");

/**
 * The control a list's own last row becomes when rows are hidden: `↓ 3 more` shows the next
 * window. The prompt keeps the keyboard and a `Client` hears no wheel, so a click is the only way
 * down the list; at the last window it starts again at the first.
 */
export const PAGE = "page";

/** Whether the room can hold a popover at all; else the pane opens. */
export const canFloat = (room: FloatRoom | undefined): room is FloatRoom =>
  room !== undefined && popoverSize(room.columns) >= MIN_COLUMNS && room.rows >= MIN_ROWS;

/**
 * Whether this run of `/open` asks for the popover: a control ran it (a plugin's `$.command.run`,
 * the footer's checkout), on a terminal in its fullscreen layout, with a cell that left room for
 * one. A person typing `/open` never floats, and neither does a terminal with no cell.`
 */
export const asksForFloat = (
  e: { origin: { kind: string }; presentation?: { isFullscreen: boolean } },
  room: FloatRoom | undefined,
): boolean => e.origin.kind === "plugin" && e.presentation?.isFullscreen === true && canFloat(room);

/** The popover's outer width in cells: the float's room, inset from the edge, edges included. */
export const popoverWidth = (room: FloatRoom) => popoverSize(room.columns);

/** The rows its body may take: the room less its two edges and the row that closes it. */
export const bodyRows = (room: FloatRoom) => Math.max(1, room.rows - CHROME);

/** The rows the menu's own list may fill: the body less the row that closes the popover. */
export const listRoom = (room: FloatRoom) => Math.max(1, bodyRows(room) - 1);

/** The menu's rows as the pane's list draws them, in a window of `rows` from `top`. */
function listFor(m: Menu, width: number, rows: number, top: number): List | undefined {
  if (m.error || m.rows === null) return undefined;
  const items = menuRows(m.rows).map((row) => ({ ...row, key: undefined }));
  const aside = Math.max(0, ...items.map((row) => cellWidth(row.aside ?? "")));
  return {
    groups: [{ label: "", active: false, rows: items }],
    rail: false,
    aside,
    // Two lines a row: a popover is short, and a long path wraps rather than losing its end.
    lines: 2,
    height: rows,
    top,
  };
}

/**
 * What the body says: the menu's rows as the pane's list draws them, in a window from `top`, or
 * the one line a menu with no rows has. The rows carry no key of their own, since the keys are
 * the prompt's while this is open.
 */
export function bodyOf(m: Menu, width: number, rows: number, top = 0): Line[] {
  const room = sheetRoom(width);
  const drawn = listFor(m, room, rows, top);
  if (!drawn) return emptyState({ text: m.error ?? WAITING.folder, width: room });
  const lines = list(drawn, room);
  if (wholeRows(drawn, room) <= rows) return lines;
  // Rows are left over: the list's own last row says how many, and a click on it shows the next.
  const last = lines.at(-1);
  return last ? [...lines.slice(0, -1), { ...last, hit: PAGE }] : lines;
}

/** The rows `top` after a click on that row: the next window, or the first again at the last. */
export function nextTop(m: Menu, room: FloatRoom, top: number): number {
  const width = popoverWidth(room);
  const rows = listRoom(room);
  const drawn = listFor(m, sheetRoom(width), rows, top);
  if (!drawn) return 0;
  const max = listTopMax(drawn, sheetRoom(width));
  return top >= max ? 0 : Math.min(max, top + rows);
}

/** The row that closes the popover, and the only one that is not the menu's. */
const closeRow = (): Line => line([span("Close", { role: "dim" })], CLOSE);

/**
 * The popover as lines for the room it is given, or nothing when the room cannot hold one: the
 * sheet's top edge with the menu's name, the rows, then Close.
 */
export function popoverSheet(m: Menu, room: FloatRoom, top = 0): Line[] | undefined {
  if (!canFloat(room)) return undefined;
  const width = popoverWidth(room);
  const body = bodyOf(m, width, listRoom(room), top);
  return popoverLines({
    title: m.title,
    width,
    body: [...body, closeRow()],
  });
}
