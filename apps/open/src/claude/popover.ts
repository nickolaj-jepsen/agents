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
import { list } from "@agents/kit-list/terminal.ts";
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
export const listRows = (room: FloatRoom) => Math.max(1, bodyRows(room) - 1);

/**
 * What the body says: the menu's rows as the pane's list draws them, in a window when they do not
 * all fit, or the one line a menu with no rows has. The rows carry no key of their own, since the
 * keys are the prompt's while this is open.
 */
export function bodyOf(m: Menu, width: number, rows: number): Line[] {
  const room = sheetRoom(width);
  if (m.error) return emptyState({ text: m.error, width: room });
  if (m.rows === null) return emptyState({ text: WAITING[m.kind], width: room });
  const items = menuRows(m.rows).map((row) => ({ ...row, key: undefined }));
  const aside = Math.max(0, ...items.map((row) => cellWidth(row.aside ?? "")));
  // Two lines a row: a popover is short, and a long path wraps rather than losing its end.
  const drawn: List = {
    groups: [{ label: "", active: false, rows: items }],
    rail: false,
    aside,
    lines: 2,
    height: rows,
    top: 0,
  };
  return list(drawn, room);
}

/** The row that closes the popover, and the only one that is not the menu's. */
const closeRow = (): Line => line([span("Close", { role: "dim" })], CLOSE);

/**
 * The popover as lines for the room it is given, or nothing when the room cannot hold one: the
 * sheet's top edge with the menu's name, the rows, then Close.
 */
export function popoverSheet(m: Menu, room: FloatRoom): Line[] | undefined {
  if (!canFloat(room)) return undefined;
  const width = popoverWidth(room);
  const body = bodyOf(m, width, listRows(room));
  return popoverLines({
    title: m.title,
    width,
    body: [...body, closeRow()],
  });
}
