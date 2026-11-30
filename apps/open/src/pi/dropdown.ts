/**
 * The menu as the dropdown the frame drew in pi before the kit had a sheet: a small box hanging
 * above the footer control it was clicked in, its rows the ones the shared gathering found and its
 * presses the ones `pressRow` carries out. A command the person types opens the sheet in the middle
 * of the screen instead; this is only for a click.
 *
 * The look is the frame's own (`@agents/kit-sheet/dropdown.ts`): the pointer `▸` and no key column,
 * a row's note right after its label in one shared column, the repository beside the title, the
 * keys in the bottom edge. It holds the keyboard while it is open — the arrows move, Enter presses,
 * Escape closes — and the pointer lights the row under it and presses on a click. The click that
 * closes it is the one pi routes to a component: a click on something that takes the keyboard, such
 * as the prompt, drops the focus this overlay held, so the draft is in front again, whole.
 *
 * The rows stand still from when they came, so a poll that lands meanwhile cannot move them under
 * the pointer. A press always closes the dropdown — as the frame's did — and what it did or why it
 * could not is said in the transcript, which is in sight again once it is gone.
 */
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  Key,
  matchesKey,
  type Component,
  type OverlayOptions,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import type { ClickAnchor } from "@agents/actions/invoke.ts";
import { cellAt, paintLines, type Painted } from "@agents/kit-core/paint/pi.ts";
import { dropdownLines, dropdownWidth, type DropdownRow } from "@agents/kit-sheet/dropdown.ts";
import { popoverLeft } from "@agents/kit-sheet/popover.ts";
import { focusOf, SETTLE_MS } from "../lib/gather.ts";
import type { Menu, Row } from "../lib/menus.ts";
import { WAITING } from "../lib/screen.ts";
import type { Pressed, Said, SheetDeps } from "./sheet.ts";

/** Rows of the terminal the dropdown keeps clear above it: its own two edges and one row's room. */
const ABOVE = 0;
/** The fewest rows it is given, however short the terminal: one row between its two edges. */
const LEAST_ROWS = 1;
/** The keys, set into its bottom edge as the frame drew them. */
const HINT = "↑↓ enter esc";
/** Rows a turn of the wheel moves the pointer through. */
const WHEEL_STEPS = 1;
/** Rows a page key moves the pointer through. */
const PAGE_STEPS = 5;

/**
 * Where the dropdown stands: its last row on the row above the footer, its left edge four cells
 * right of the click and inside the screen's edges — the frame's own overlay (`bottom-left`, one row
 * up, `col = click - 4`). The footer is the last thing pi draws, so the menu's bottom edge is the
 * row right above it and nothing of the editor comes between the two; a row of slack is kept under
 * it so the edge never lands on the footer itself. pi asks for the options once and reads them at
 * each render, so each is a getter: a resize moves it while it is open.
 */
export const dropdownOptions = (
  tui: TUI,
  clicked: ClickAnchor,
  width: () => number,
): OverlayOptions => ({
  anchor: "bottom-left",
  // One row up from the screen's bottom edge: the footer's row, not the prompt's.
  offsetY: -1,
  get width() {
    return width();
  },
  get col() {
    return popoverLeft(tui.terminal.columns, width(), clicked.column);
  },
  get maxHeight() {
    return Math.max(LEAST_ROWS + 2, tui.terminal.rows - ABOVE - 2);
  },
});

/** A row as the dropdown draws it: its place is kept, and one that cannot run says why beside it. */
export const dropdownRow = (row: Row): DropdownRow => {
  const note = row.unavailable ?? row.description;
  return {
    label: row.label,
    ...(note ? { note } : {}),
    disabled: row.action === undefined,
    hit: row.id,
  };
};

/**
 * The menu's rows for the dropdown, or the one row that says what it is doing: the frame draws no
 * blank state of its own, so the waiting and the error are rows like any other.
 */
export const dropdownRows = (menu: Menu): DropdownRow[] => {
  if (menu.error) return [{ label: menu.error, disabled: true }];
  if (menu.rows === null) return [{ label: WAITING[menu.kind], disabled: true }];
  return menu.rows.map(dropdownRow);
};

/** The dropdown's width: as wide as its title and every row read, and no wider than the screen. */
export const dropdownSize = (menu: Menu, clicked: ClickAnchor): number =>
  dropdownWidth(clicked.columns, menu.title, dropdownRows(menu), menu.context);

export class MenuDropdown implements Component {
  private rows: DropdownRow[];
  private focus: string | undefined;
  private hover: string | undefined;
  /** The first row the window shows. */
  private top = 0;
  /** What the window last showed: how many rows a move may step through. */
  private count = 1;
  /** What is to be said once it is gone: a row's press, and what the menu refused as it opened. */
  private said: Said[] = [];
  /** A press is being carried out: another is dropped. */
  private isBusy = false;
  /** When the rows came. */
  private shownAt = Date.now();
  private painted: Painted | undefined;
  private focusedValue = false;
  private blurTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * A click outside an overlay never reaches it, but a click on something focusable behind it takes
   * the keyboard, and that focus loss is the one dismissal signal an overlay receives. A blur can
   * also be half of a redundant re-focus, so the close waits a tick and a refocus cancels it.
   */
  get focused() {
    return this.focusedValue;
  }

  set focused(value: boolean) {
    this.focusedValue = value;
    if (value) {
      clearTimeout(this.blurTimer);
      this.blurTimer = undefined;
      return;
    }
    this.blurTimer ??= setTimeout(() => {
      this.blurTimer = undefined;
      this.deps.done(this.said);
    }, 0);
  }

  constructor(
    private readonly tui: TUI,
    private readonly theme: Theme,
    private menu: Menu,
    private readonly deps: SheetDeps,
  ) {
    this.rows = dropdownRows(menu);
    this.focus = dropdownRows(menu).find((row) => row.hit === focusOf(menu, undefined))?.hit;
  }

  /** The menu's rows have come: they stand still from here, and the keyboard is on its own row. */
  show(menu: Menu) {
    this.menu = menu;
    this.rows = dropdownRows(menu);
    this.shownAt = Date.now();
    this.focus = this.rows.find((row) => row.hit === focusOf(menu, undefined))?.hit;
    this.top = 0;
    this.tui.requestRender();
  }

  invalidate() {}

  /** One line to say once the dropdown is gone: what `open.json` got wrong, said as it opens. */
  say(said: Said) {
    this.said = [...this.said, said];
  }

  /** The row the keyboard is on. */
  private selected() {
    return this.rows.find((row) => row.hit === this.focus);
  }

  /** Puts the keyboard on a row, and moves the window only as far as keeping it in view needs. */
  private focusOn(row: DropdownRow | undefined) {
    if (row) this.focus = row.hit;
    const at = this.rows.indexOf(row as DropdownRow);
    if (at < this.top) this.top = at;
    if (at >= this.top + this.count) this.top = at - this.count + 1;
    this.top = Math.max(0, Math.min(this.top, Math.max(1, this.rows.length) - this.count));
    this.tui.requestRender();
  }

  private move(by: number) {
    if (this.rows.length === 0) return;
    const at = this.rows.findIndex((row) => row.hit === this.focus);
    const to = Math.max(0, Math.min(at < 0 ? 0 : at + by, this.rows.length - 1));
    this.focusOn(this.rows[to]);
  }

  /**
   * Carries a press out, and closes: as the frame's dropdown did, a row that cannot run says why in
   * the transcript rather than keeping the menu open over it. Not before the rows have stood still
   * for a moment, and not while another press is under way.
   */
  private press(row: DropdownRow | undefined) {
    const pressed = row && this.menu.rows?.find((each) => each.id === row.hit);
    if (!pressed || this.isBusy || Date.now() - this.shownAt < SETTLE_MS) return;
    this.isBusy = true;
    void this.deps.press(pressed).then(
      ({ said }: Pressed) => this.deps.done([...this.said, ...said]),
      (error) =>
        this.deps.done([
          ...this.said,
          { text: `${pressed.label}: ${String(error)}`, tone: "warning" },
        ]),
    );
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || matchesKey(data, "ctrl+c"))
      return this.deps.done(this.said);
    if (matchesKey(data, Key.up) || matchesKey(data, Key.shift("tab"))) return this.move(-1);
    if (matchesKey(data, Key.down) || matchesKey(data, Key.tab)) return this.move(1);
    if (matchesKey(data, Key.pageUp)) return this.move(-PAGE_STEPS);
    if (matchesKey(data, Key.pageDown)) return this.move(PAGE_STEPS);
    if (matchesKey(data, Key.enter)) return this.press(this.selected());
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const hit = cellAt(this.painted?.cells[event.y], event.x)?.hit ?? this.painted?.hits[event.y];
    if (event.type === "wheel") {
      if (event.wheelDelta) this.move(Math.sign(event.wheelDelta) * WHEEL_STEPS);
      return { handled: true };
    }
    // The pointer is where any event says, a press as much as a move: the hover lights the row's
    // label and leaves the pointer of the keyboard where it was.
    const moved = hit !== this.hover;
    this.hover = hit;
    if (event.type === "move") return { handled: true, render: moved };
    if (event.button !== "left") return { handled: true, render: moved };
    if (event.type === "press") return { focus: true, render: moved };
    if (event.type === "click" && hit !== undefined) {
      this.press(this.rows.find((row) => row.hit === hit));
    }
    return { handled: true, render: moved };
  }

  render(width: number): readonly string[] {
    const w = Math.max(1, width);
    // The room above the footer's row, less the dropdown's two edges: what its rows may take.
    const room = Math.max(LEAST_ROWS, this.tui.terminal.rows - ABOVE - 2);
    this.count = Math.max(1, Math.min(this.rows.length || 1, room));
    // Keep the row the keyboard is on in the window, and the window on the list.
    const at = this.rows.findIndex((row) => row.hit === this.focus);
    if (at >= 0) {
      if (at < this.top) this.top = at;
      if (at >= this.top + this.count) this.top = at - this.count + 1;
    }
    this.top = Math.max(0, Math.min(this.top, Math.max(0, this.rows.length - this.count)));
    const lines = dropdownLines({
      title: this.menu.title,
      ...(this.menu.context ? { context: this.menu.context } : {}),
      width: w,
      rows: this.rows,
      start: this.top,
      count: this.count,
      ...(this.focus ? { selected: this.focus } : {}),
      ...(this.hover ? { hovered: this.hover } : {}),
      hint: HINT,
    });
    this.painted = paintLines(this.theme, lines, w, { fill: true });
    return this.painted.lines;
  }
}
