/**
 * The checkout's menu as a dropdown: the footer's own popover, floating over the transcript just
 * above the prompt, instead of the pane `/open` takes.
 *
 * The drawing is the shared one (`@agents/kit-sheet/dropdown.ts`): the pre-sheet pi chrome's
 * look — the title in the top rule, one single-line choice per row with its note beside it, and
 * the only control it needs in the foot. The room comes from the engine's `BesidePrompt` cell
 * (its `ui.render` hook in `claude.tsx`): the columns a floating Box may reach in from the
 * terminal's right edge, and the rows above the top of what is stacked on the prompt. A cell of width 0 always fits and takes no
 * room, so the dropdown is drawn from an empty one — a plugin beside this one, spellfix's typo
 * count say, keeps every column it asked for.
 *
 * The prompt keeps the keyboard: a `BesidePrompt` cell takes no Button and its `Client` is never
 * given Escape. So nothing here advertises a key it cannot honour — the foot says `Close`, which
 * is a click, and the rows are clicked, not numbered. A menu longer than the room says so in a row
 * of its own (`↓ 3 more`) that a click moves on, so no choice is left unreachable.
 */
import { cellWidth, type Line } from "@agents/kit-core/lines.ts";
import { closeHit } from "@agents/kit-frame/contract.ts";
import { dropdownLines, dropdownWidth, type DropdownRow } from "@agents/kit-sheet/dropdown.ts";
import { popoverSize } from "@agents/kit-sheet/popover.ts";
import type { Menu, MenuKind, Row } from "../lib/menus.ts";
import { WAITING } from "../lib/screen.ts";

/** What a `BesidePrompt` cell is given to float in, from the engine's own figures (`floatRoomOf`). */
export type FloatRoom = {
  /** Columns the dropdown is sized for: it is drawn at most four narrower (`popoverSize`). */
  columns: number;
  /** Rows it may reach above the top of what is stacked on the prompt. */
  rows: number;
};

/** The cells `popoverSize` keeps free of the columns it is given. */
const MARGIN = 4;

/**
 * The room a dropdown has. The engine counts `floatColumns` in from the terminal's right edge, and a
 * Box floating from an empty cell starts at the prompt's: what cells beside the prompt take (a pet)
 * is out of its reach, and a wider Box is cut on its left. They stand in for the margin.
 * @param beside The columns those cells take (`besideColumns`).
 */
export const floatRoomOf = (
  p: { floatColumns: number; floatRows: number },
  beside: number,
): FloatRoom => ({
  columns: Math.min(p.floatColumns, p.floatColumns - beside + MARGIN),
  rows: p.floatRows,
});

/**
 * The narrowest a dropdown is drawn, and the fewest rows it is drawn in: less than this and the
 * menu takes the pane instead, which is where it goes on a terminal with no cell at all.
 */
export const MIN_COLUMNS = 24;
export const MIN_ROWS = 4;

/** The rows the dropdown takes besides its choices: the top rule and the foot. */
const EDGES = 2;

/** The one control the foot carries: Close, taken as a row's own press is (`closeOf`). */
export const CLOSE = closeHit("close");

/**
 * The control a menu's own last row becomes when choices are left over: `↓ 3 more` shows the next
 * page. The prompt keeps the keyboard and a `Client` hears no wheel, so a click is the only way
 * down the list; at the last page it starts again at the first.
 */
export const PAGE = "page";

/** The plugin whose click opens the dropdown: the footer's checkout, and no other plugin's. */
export const FOOTER = "footer";

/**
 * The footer's controls whose menus are this mod's, by the keys the footer draws them under
 * (`HIT_OPEN` and `HIT_GIT` in `plugins/footer/src/lib/row.ts`). A press on one opens the menu here,
 * in the press itself, so no `/open` or `/git` is queued behind a turn or written to the transcript.
 */
export const FOOTER_MENUS: Readonly<Record<string, MenuKind>> = { path: "folder", branch: "git" };

/** Whether a press on the footer floats its menu: a fullscreen terminal whose cell left room. */
export const pressFloats = (isFullscreen: boolean, room: FloatRoom | undefined): boolean =>
  isFullscreen && canFloat(room);

/** Whether the room can hold a dropdown at all; else the pane opens. */
export const canFloat = (room: FloatRoom | undefined): room is FloatRoom =>
  room !== undefined && popoverSize(room.columns) >= MIN_COLUMNS && room.rows >= MIN_ROWS;

/**
 * Whether this run of `/open` asks for the dropdown: the footer's checkout was clicked (a plugin's
 * `$.command.run`, named in `origin`), on a terminal in its fullscreen layout, with a cell that
 * left room for one. A person typing `/open` never floats, no other plugin's call does, and
 * neither does a terminal with no cell. An engine that names no plugin still asks the same way.
 */
export const asksForFloat = (
  e: { origin: { kind: string; name?: string }; presentation?: { isFullscreen: boolean } },
  room: FloatRoom | undefined,
): boolean =>
  e.origin.kind === "plugin" &&
  (e.origin.name === undefined || e.origin.name === FOOTER) &&
  e.presentation?.isFullscreen === true &&
  canFloat(room);

/** The rows its choices may take: the room less its two rules. */
export const bodyRows = (room: FloatRoom) => Math.max(1, room.rows - EDGES);

/** Cells one row of a sentence may take: the dropdown's own longest label column (it caps at 26). */
const LABEL_MAX = 26;

/** The word a row says when it cannot run, and what the pane says beside it. */
const noteOf = (row: Row) => row.unavailable ?? row.description;

/**
 * The menu's choices as the dropdown takes them, in the menu's own words: the layout measures
 * every row and then windows them (`start` and `count`), so the note column stands still while a
 * page moves — nothing here pads a label. A row that cannot run keeps its place and is drawn dim,
 * and it is still a target: pressing it is how the person learns why, as the pane's keys are.
 */
function choicesOf(m: Menu): DropdownRow[] {
  if (m.error) return wrapText(m.error).map((label) => ({ label, disabled: true }));
  if (m.rows === null) return [{ label: WAITING[m.kind], disabled: true }];
  return m.rows.map((row) => {
    const note = noteOf(row);
    return {
      label: row.label,
      ...(note ? { note } : {}),
      ...(row.action === undefined ? { disabled: true } : {}),
      ...(note || row.action ? { hit: row.id } : {}),
    };
  });
}

/** `text` in chunks of a label's width, so a sentence a menu has no rows for still fits one. */
function wrapText(text: string): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let at = "";
  for (const word of words) {
    const next = at ? `${at} ${word}` : word;
    if (cellWidth(next) <= LABEL_MAX || at === "") at = next;
    else {
      lines.push(at);
      at = word;
    }
  }
  if (at) lines.push(at);
  return lines;
}

/** Whether the menu has more choices than one page holds, and so needs a row of its own. */
const needsPage = (m: Menu, room: FloatRoom) => choicesOf(m).length > bodyRows(room);

/** The choices one page shows: one fewer when the page's own row is needed. */
export const pageSize = (m: Menu, room: FloatRoom) =>
  Math.max(1, bodyRows(room) - (needsPage(m, room) ? 1 : 0));

/** What the page row says: how many are below, or, at the last page, how many are above it. */
function pageLabel(m: Menu, room: FloatRoom, start: number): string {
  const total = choicesOf(m).length;
  const below = total - start - pageSize(m, room);
  return below > 0 ? `↓ ${below} more` : `↑ ${start} above`;
}

/** The page's first choice after a click on that row: the next page, or the first again. */
export function nextStart(m: Menu, room: FloatRoom, start: number): number {
  const total = choicesOf(m).length;
  return start + pageSize(m, room) >= total ? 0 : start + pageSize(m, room);
}

/**
 * The dropdown as lines for the room it is given, from `start`, or nothing when the room cannot
 * hold one: the title in the top rule, the page's choices, and Close in the foot.
 */
export function drawPopover(m: Menu, room: FloatRoom, start = 0): Line[] | undefined {
  if (!canFloat(room)) return undefined;
  const size = pageSize(m, room);
  const isPaged = needsPage(m, room);
  // The page's own row is placed after the page's last choice and the window widened by it, so
  // every row the drawing is measured on is in one list — the notes keep one column across pages.
  const choices = choicesOf(m);
  const rows = isPaged
    ? [
        ...choices.slice(0, start + size),
        { label: pageLabel(m, room, start), hit: PAGE },
        ...choices.slice(start + size),
      ]
    : choices;
  return dropdownLines({
    title: m.title,
    ...(m.context ? { context: m.context } : {}),
    width: dropdownWidth(room.columns, m.title, rows, m.context),
    rows,
    start: start,
    count: isPaged ? size + 1 : undefined,
    // The keys are the prompt's; the foot says the one control this drawing has.
    hint: "Close",
    hintHit: CLOSE,
  });
}
