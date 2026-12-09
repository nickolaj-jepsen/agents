/**
 * A pi extension's plumbing, the counterpart of `host.tsx` for a Claude Code mod: standing an
 * overlay on the rule over pi's prompt, so the draft it is about stays in sight, and a sidebar on
 * the right behind a divider that a drag moves.
 *
 * pi gives an extension no row number for its prompt. A widget is mounted above the prompt (the
 * mark), found in pi's stack of components, and the rows drawn after it are counted.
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
import { blank, type Line } from "../lines.ts";
import { tokens } from "../tokens.ts";
import { cellAt, paintLines, paintText, type Cell } from "./pi.ts";

/**
 * A widget above the prompt that is one line whose parts are pressed with the mouse: it draws the
 * line `read` gives, with the control under the pointer as `hover`, and no row while `read` gives
 * nothing. A left click on a control calls `press` with its hit. A widget never takes the
 * keyboard, so the line names the key that opens it.
 */
export class OneLineBand implements Component {
  private cells: Cell[] = [];
  private hover: string | undefined;

  constructor(
    private readonly theme: Theme,
    /** The line to draw at this width, or nothing while there is nothing to show. */
    private readonly read: (room: { width: number; hover: string | undefined }) => Line | undefined,
    private readonly press: (hit: string) => void,
  ) {}

  invalidate(): void {}

  render(width: number): string[] {
    const drawn = this.read({ width, hover: this.hover });
    if (!drawn) {
      this.cells = [];
      this.hover = undefined;
      return [];
    }
    const painted = paintLines(this.theme, [drawn], width);
    this.cells = painted.cells[0] ?? [];
    return painted.lines;
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const hit = event.y === 0 ? cellAt(this.cells, event.x)?.hit : undefined;
    if (event.type === "move") {
      if (hit === this.hover) return undefined;
      this.hover = hit;
      // pi drops a result that is not `handled`, and its `render` with it.
      return { handled: true, render: true };
    }
    if (hit === undefined || event.button !== "left") return undefined;
    if (event.type === "click") this.press(hit);
    return event.type === "press" || event.type === "click" ? { handled: true } : undefined;
  }
}

/** Mounted above the prompt and drawing nothing: the mark the prompt is found by. */
export class PromptMark implements Component {
  invalidate(): void {}

  render(): readonly string[] {
    return [];
  }
}

/** A component that holds others under each other, as pi's screen and its parts do. */
type Stacked = { children?: Component[] };

/**
 * Rows from the prompt's top rule to the bottom of the terminal: the prompt, and whatever pi
 * draws under it. pi stacks its screen as one list, with the widgets above the prompt as the
 * entry before it, so everything after the entry holding `mark` is counted. Undefined when pi's
 * screen is not laid out that way: the caller then keeps to the bottom edge.
 */
export function rowsFromPrompt(tui: TUI, mark: Component): number | undefined {
  const stack = (tui as Stacked).children;
  if (!Array.isArray(stack)) return undefined;
  const at = stack.findIndex((entry) => (entry as Stacked).children?.includes(mark));
  if (at < 0 || at === stack.length - 1) return undefined;
  let rows = 0;
  for (const entry of stack.slice(at + 1)) rows += entry.render(tui.terminal.columns).length;
  return rows;
}

export type PromptStandOptions = {
  /**
   * The widget the prompt is found by, when the extension mounts one that draws (linear-issue's
   * chip). Without it the stand makes a `PromptMark`, which the caller mounts as its widget.
   */
  mark?: () => Component | undefined;
  /** The overlay's width for the terminal's columns. */
  width: (columns: number) => number;
  /** Rows left to the chat over the overlay; 1 unless given. */
  above?: number;
};

export type PromptStand = {
  /** The mark to mount above the prompt while the overlay is open, unless `mark` was given. */
  readonly mark: PromptMark;
  /**
   * Rows from the prompt's rule to the bottom edge, 0 when they cannot be counted. Measured once
   * a tick: one render asks several times, and each counts pi's whole prompt again.
   */
  below(): number;
  /** The overlay's options for `ctx.ui.custom`, each read as pi asks for it at a render. */
  overlayOptions(): OverlayOptions;
};

/**
 * Stands an overlay on the prompt's rule: centred, its sides running down to the rule `below()`
 * rows over the bottom edge. `tui` answers the overlay's screen, known once pi has built it;
 * until then the stand counts no rows.
 */
export function promptStand(tui: () => TUI | undefined, options: PromptStandOptions): PromptStand {
  const own = new PromptMark();
  const markOf = options.mark ?? (() => own);
  const above = options.above ?? 1;
  let measured: number | undefined;
  const below = () => {
    if (measured === undefined) {
      const screen = tui();
      const mark = markOf();
      measured = (screen && mark && rowsFromPrompt(screen, mark)) || 0;
      queueMicrotask(() => {
        measured = undefined;
      });
    }
    return measured;
  };
  return {
    mark: own,
    below,
    // A resize or a taller draft moves the rule while the overlay is open, so each value is
    // read when pi asks for it.
    overlayOptions: () => ({
      anchor: "bottom-center",
      get width() {
        const screen = tui();
        return screen && options.width(screen.terminal.columns);
      },
      get maxHeight() {
        const screen = tui();
        return screen && Math.max(1, screen.terminal.rows - above - below());
      },
      get margin() {
        return { bottom: below() };
      },
    }),
  };
}

// ---- the sidebar

/** Cells left of the screen: the divider, a blank cell on either side of it. */
const GUTTER = 3;
/** The divider's cell in the gutter. */
const DIVIDER = 1;
/** Rows under the sidebar: the editor between its rules, and the footer. */
const BELOW = 6;
/** The narrowest the screen is, and the least a drag leaves of the transcript beside it. */
const NARROWEST = 44;
const BESIDE = 20;

/** What the sidebar says to a screen's reducer, besides the intents only that screen has. */
export type SidebarIntent<Zone extends string = string> =
  | { do: "hover"; hit?: string }
  | { do: "scroll"; zone: Zone; by: number }
  | { do: "press"; hit: string };

/** The room a screen is drawn in; a screen adds what else its options carry. */
export type SidebarRoom = { width: number; height: number };

/**
 * A screen the sidebar draws: its state, reducer, keys and the rows its wheel scrolls. `O` is
 * its options, made from the room by the caller. A plugin's `lib/screen.ts` has this shape.
 */
export type SidebarScreen<S extends { hover?: string }, I, E, Z, Zone extends string, O> = {
  draw(state: S, options: O): { lines: Line[]; zones: Z };
  reduce(state: S, intent: I | SidebarIntent<Zone>, options: O): { state: S; effect?: E };
  keyIntent(key: string, state: S, options: O): I | undefined;
  zoneAt(zones: Z, y: number): Zone | undefined;
  /** Rows a wheel notch scrolls. */
  wheelRows: number;
};

/**
 * The width of one plugin's sidebar. Each plugin makes its own, so a drag in one is not
 * remembered by another: it is kept while pi runs.
 */
export function sidebarFrame() {
  let dragged: number | undefined;
  /**
   * The screen's width: where a drag of the divider left it, else 64 columns or 45% of the
   * terminal, whichever is smaller; never under 44, nor wider than leaves the transcript 20.
   */
  const width = (columns: number) => {
    const widest = Math.max(NARROWEST, columns - GUTTER - BESIDE);
    return Math.max(
      NARROWEST,
      Math.min(widest, dragged ?? Math.min(64, Math.floor(columns * 0.45))),
    );
  };
  return {
    width,
    /** The divider followed to `screenX`; whether the width changed. */
    drag(columns: number, screenX: number) {
      const before = width(columns);
      dragged = columns - screenX - (GUTTER - DIVIDER);
      // Kept as the width it came to, so the next drag starts from what is drawn.
      dragged = width(columns);
      return dragged !== before;
    },
    /**
     * The overlay's options: on the right from the top. Its width is read at each render, so it
     * follows the terminal when it is resized, and the divider while it is dragged.
     */
    options(columns: () => number): OverlayOptions {
      return {
        anchor: "top-right",
        get width() {
          return Math.min(columns(), width(columns()) + GUTTER);
        },
      };
    },
  };
}

/** A key as a screen names it: `up`, `enter`, or the character typed. */
function keyName(data: string): string | undefined {
  if (matchesKey(data, Key.up)) return "up";
  if (matchesKey(data, Key.down)) return "down";
  if (matchesKey(data, Key.pageUp)) return "pageup";
  if (matchesKey(data, Key.pageDown)) return "pagedown";
  if (matchesKey(data, Key.enter)) return "enter";
  if (matchesKey(data, Key.escape)) return "escape";
  return [...data].length === 1 ? data : undefined;
}

/**
 * A screen in an overlay on the right, from the top down to the editor, which stays in view,
 * behind a divider that a drag moves. Keys and the mouse go through the screen's reducer; the
 * subclass says what an effect of the reducer carries out, and may close with `done`.
 */
export abstract class Sidebar<
  S extends { hover?: string },
  I,
  E,
  Z,
  Zone extends string,
  O,
> implements Component {
  protected state: S;
  private width = 0;
  private cells: Cell[][] = [];
  private zones = {} as Z;
  /** The pointer is on the divider, or dragging it: it is drawn bright. */
  private grip: "over" | "dragging" | undefined;

  constructor(
    protected readonly tui: TUI,
    private readonly theme: Theme,
    private readonly frame: ReturnType<typeof sidebarFrame>,
    private readonly screen: SidebarScreen<S, I, E, Z, Zone, O>,
    private readonly optionsFor: (room: SidebarRoom) => O,
    state: S,
    /** Closes the sidebar, from a key that is no intent (ctrl+c). */
    protected readonly close: () => void,
  ) {
    this.state = state;
  }

  invalidate() {}

  /** What an effect of the reducer carries out. */
  protected abstract carryOut(effect: E): void;

  /** Whether intents are dropped: a main action is under way. */
  protected isBusy() {
    return false;
  }

  private options(): O {
    return this.optionsFor({
      width: this.width || this.frame.width(this.tui.terminal.columns),
      height: Math.max(12, this.tui.terminal.rows - BELOW),
    });
  }

  act(intent: I | SidebarIntent<Zone>) {
    if (this.isBusy()) return;
    const { state, effect } = this.screen.reduce(this.state, intent, this.options());
    this.state = state;
    if (effect !== undefined) this.carryOut(effect);
    this.tui.requestRender();
  }

  handleInput(data: string): void {
    if (this.state.hover) this.state = { ...this.state, hover: undefined };
    if (matchesKey(data, "ctrl+c")) return this.close();
    const key = keyName(data);
    const intent =
      key === undefined ? undefined : this.screen.keyIntent(key, this.state, this.options());
    if (intent) this.act(intent);
    else this.tui.requestRender();
  }

  /** A press on the divider takes the pointer until it is let go; `undefined` for any other event. */
  private handleGrip(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (this.grip === "dragging") {
      if (event.type === "drag")
        return {
          handled: true,
          render: this.frame.drag(this.tui.terminal.columns, event.screenX),
        };
      // Let go where the divider is; the pointer's next move says otherwise.
      this.grip = "over";
      return { handled: true, render: true };
    }
    const was = this.grip;
    // The blank cell left of the divider is not it: the last the overlay hears of a pointer that
    // leaves for the transcript, so the divider is not left bright.
    this.grip = event.x >= DIVIDER && event.x < GUTTER ? "over" : undefined;
    if (!this.grip) {
      if (was) this.tui.requestRender();
      return undefined;
    }
    if (this.state.hover) this.act({ do: "hover", hit: undefined });
    if (event.type === "press" && event.button === "left") {
      this.grip = "dragging";
      return { capture: true, focus: true };
    }
    return { handled: true, render: was !== this.grip };
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const grip = this.handleGrip(event);
    if (grip) return grip;
    const x = event.x - GUTTER;
    const hit = x >= 0 ? cellAt(this.cells[event.y], x)?.hit : undefined;
    // The pointer is where any event says, a press as much as a move.
    if (hit !== this.state.hover) this.act({ do: "hover", hit });
    if (event.type === "move") return { handled: true };
    if (event.type === "wheel") {
      const zone = this.screen.zoneAt(this.zones, event.y);
      if (zone && event.wheelDelta)
        this.act({
          do: "scroll",
          zone,
          by: Math.sign(event.wheelDelta) * this.screen.wheelRows,
        });
      return { handled: true };
    }
    if (event.button !== "left") return { handled: true };
    if (event.type === "press") return { handled: true, focus: true };
    if (event.type === "click" && hit) this.act({ do: "press", hit });
    return { handled: true };
  }

  render(width: number): string[] {
    this.width = Math.max(1, width - GUTTER);
    const options = this.options();
    const height = Math.max(12, this.tui.terminal.rows - BELOW);
    const drawn = this.screen.draw(this.state, options);
    // Every row of the sidebar's height, so the divider runs down to the editor.
    const lines = [
      ...drawn.lines,
      ...Array.from({ length: Math.max(0, height - drawn.lines.length) }, blank),
    ];
    const painted = paintLines(this.theme, lines, this.width, { fill: true });
    this.cells = painted.cells;
    this.zones = drawn.zones;
    const divider = paintText(this.theme, tokens.glyph.rail, {
      role: this.grip ? "text" : "border",
      bold: this.grip === "dragging" || undefined,
    });
    const gutter = " ".repeat(DIVIDER) + divider + " ".repeat(GUTTER - DIVIDER - 1);
    return painted.lines.map((row) => gutter + row);
  }
}
