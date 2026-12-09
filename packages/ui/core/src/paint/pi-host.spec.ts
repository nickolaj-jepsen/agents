import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Component, TUI, TuiMouseEvent } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { line, span } from "../lines.ts";
import {
  OneLineBand,
  PromptMark,
  promptStand,
  rowsFromPrompt,
  Sidebar,
  sidebarFrame,
  type SidebarScreen,
} from "./pi-host.ts";

/** A part of the screen drawing `rows` rows, counting how often it is asked to. */
const part = (rows: number) => {
  const drawn = { calls: 0 };
  const component: Component = {
    invalidate() {},
    render: () => {
      drawn.calls++;
      return Array.from({ length: rows }, () => "row");
    },
  };
  return Object.assign(component, { drawn });
};

/** pi's screen as it is stacked: the chat, the widgets above the prompt, the prompt, the footer. */
const screen = (mark: Component, { columns = 80, rows = 30 } = {}) => {
  const prompt = part(3);
  const footer = part(2);
  const size = { columns, rows };
  const tui = {
    terminal: size,
    children: [part(10), { ...part(0), children: [mark] }, prompt, footer],
  } as unknown as TUI;
  return { tui, size, prompt, footer };
};

const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe("rowsFromPrompt", () => {
  it("counts the rows of every part after the one holding the mark", () => {
    const mark = new PromptMark();
    expect(rowsFromPrompt(screen(mark).tui, mark)).toBe(5);
  });

  it("finds nothing when the mark is not mounted", () => {
    expect(rowsFromPrompt(screen(new PromptMark()).tui, new PromptMark())).toBeUndefined();
  });

  it("finds nothing when the mark's part is the last, or the screen is not a stack", () => {
    const mark = new PromptMark();
    const last = { terminal: { columns: 80, rows: 30 }, children: [{ children: [mark] }] };
    expect(rowsFromPrompt(last as unknown as TUI, mark)).toBeUndefined();
    const flat = { terminal: { columns: 80, rows: 30 } };
    expect(rowsFromPrompt(flat as unknown as TUI, mark)).toBeUndefined();
  });
});

describe("PromptMark", () => {
  it("draws no row", () => {
    expect(new PromptMark().render()).toEqual([]);
  });
});

describe("promptStand", () => {
  it("stands on its own mark when given none", () => {
    let tui: TUI | undefined;
    const stand = promptStand(() => tui, { width: (c) => c });
    expect(stand.mark).toBeInstanceOf(PromptMark);
    tui = screen(stand.mark).tui;
    expect(stand.below()).toBe(5);
  });

  it("measures the rows under the prompt once a tick, and again after it", async () => {
    const mark = new PromptMark();
    const { tui, prompt } = screen(mark);
    const stand = promptStand(() => tui, { width: (c) => c, mark: () => mark });
    expect(stand.below()).toBe(5);
    expect(stand.below()).toBe(5);
    expect(prompt.drawn.calls).toBe(1);
    await tick();
    expect(stand.below()).toBe(5);
    expect(prompt.drawn.calls).toBe(2);
  });

  it("stands on the bottom edge before the overlay's screen is known or the mark is mounted", () => {
    const { tui } = screen(new PromptMark());
    expect(promptStand(() => undefined, { width: (c) => c }).below()).toBe(0);
    // linear-issue's chip is made when pi first draws the widget, so its getter can answer none.
    expect(promptStand(() => tui, { width: (c) => c, mark: () => undefined }).below()).toBe(0);
  });

  it("places the overlay over the prompt's rule, read at each render", async () => {
    const mark = new PromptMark();
    const { tui, size } = screen(mark, { columns: 100, rows: 30 });
    const stand = promptStand(() => tui, { width: (c) => c - 30, mark: () => mark });
    const options = stand.overlayOptions();
    expect(options.anchor).toBe("bottom-center");
    expect(options.width).toBe(70);
    // A row above the sheet is left to the chat by default.
    expect(options.maxHeight).toBe(30 - 1 - 5);
    expect(options.margin).toEqual({ bottom: 5 });
    size.columns = 60;
    size.rows = 20;
    await tick();
    expect(options.width).toBe(30);
    expect(options.maxHeight).toBe(20 - 1 - 5);
  });

  it("leaves the rows asked for above the overlay, and never less than one row for it", () => {
    const mark = new PromptMark();
    const { tui } = screen(mark, { rows: 4 });
    expect(
      promptStand(() => tui, { width: (c) => c, mark: () => mark, above: 0 }).overlayOptions()
        .maxHeight,
    ).toBe(1);
    const roomy = screen(mark, { rows: 30 }).tui;
    expect(
      promptStand(() => roomy, { width: (c) => c, mark: () => mark, above: 3 }).overlayOptions()
        .maxHeight,
    ).toBe(22);
  });
});

// ---- the sidebar

type State = { hover?: string; log: string[] };
type Intent =
  | { do: "hover"; hit?: string }
  | { do: "scroll"; zone: "list"; by: number }
  | { do: "press"; hit: string }
  | { do: "move"; by: number }
  | { do: "quit" };
type Options = { width: number; height: number };

const theme = new Proxy(
  {},
  {
    get:
      () =>
      (...args: unknown[]) =>
        String(args.at(-1)),
  },
) as unknown as Theme;

const fake: SidebarScreen<State, Intent, "close", { list: [number, number] }, "list", Options> = {
  draw: (_s, o) => ({
    lines: [line([span("row zero", { hit: "zero" })]), line([span("row one", { hit: "one" })])],
    zones: { list: [0, o.height] },
  }),
  reduce: (s, i) => {
    if (i.do === "hover") return { state: { ...s, hover: i.hit } };
    if (i.do === "quit") return { state: s, effect: "close" };
    return { state: { ...s, log: [...s.log, JSON.stringify(i)] } };
  },
  keyIntent: (key) =>
    key === "down" ? { do: "move", by: 1 } : key === "q" ? { do: "quit" } : undefined,
  zoneAt: (zones, y) => (y >= zones.list[0] && y < zones.list[1] ? "list" : undefined),
  wheelRows: 3,
};

class Probe extends Sidebar<State, Intent, "close", { list: [number, number] }, "list", Options> {
  closed = 0;
  carried = 0;
  busy = false;
  rooms: Options[] = [];
  constructor(tui: TUI, frame = sidebarFrame()) {
    super(
      tui,
      theme,
      frame,
      fake,
      (room) => (this.rooms.push(room), room),
      { log: [] },
      () => this.closed++,
    );
  }
  protected carryOut() {
    this.carried++;
  }
  protected override isBusy() {
    return this.busy;
  }
  get seen() {
    return this.state;
  }
}

const bench = (columns = 160, rows = 40) => {
  const renders = { count: 0 };
  const tui = {
    terminal: { columns, rows },
    requestRender: () => renders.count++,
  } as unknown as TUI;
  return { tui, renders };
};

const mouse = (
  type: TuiMouseEvent["type"],
  x: number,
  y: number,
  extra: Partial<TuiMouseEvent> = {},
) =>
  ({
    type,
    button: "left",
    x,
    y,
    screenX: x,
    screenY: y,
    width: 0,
    height: 0,
    shift: false,
    alt: false,
    ctrl: false,
    ...extra,
  }) as TuiMouseEvent;

describe("sidebarFrame", () => {
  it("is 45% of the terminal up to 64, never under 44 nor leaving the transcript 20", () => {
    const { width } = sidebarFrame();
    expect(width(100)).toBe(45);
    expect(width(200)).toBe(64);
    expect(width(60)).toBe(44);
  });

  it("keeps a drag as the width it came to, per frame", () => {
    const frame = sidebarFrame();
    expect(frame.drag(160, 60)).toBe(true);
    expect(frame.width(160)).toBe(160 - 60 - 2);
    expect(frame.drag(160, 60)).toBe(false);
    frame.drag(160, 0);
    expect(frame.width(160)).toBe(160 - 3 - 20);
    expect(sidebarFrame().width(160)).toBe(64);
  });

  it("reads its overlay width at each render", () => {
    const frame = sidebarFrame();
    let columns = 160;
    const options = frame.options(() => columns);
    expect(options.width).toBe(67);
    columns = 50;
    expect(options.width).toBe(47);
  });
});

describe("Sidebar", () => {
  it("pads the drawing to the room's height and puts the divider in the gutter", () => {
    const { tui } = bench(160, 40);
    const rows = new Probe(tui).render(100);
    expect(rows).toHaveLength(34);
    expect(rows[0]?.startsWith(" │ row zero")).toBe(true);
    expect(rows[10]?.startsWith(" │ ")).toBe(true);
  });

  it("scrolls by the wheel's rows in the zone under the pointer, and hovers", () => {
    const { tui } = bench();
    const panel = new Probe(tui);
    panel.render(100);
    expect(panel.handleMouse(mouse("wheel", 10, 5, { wheelDelta: -2 }))).toEqual({ handled: true });
    expect(panel.seen.log).toEqual(['{"do":"scroll","zone":"list","by":-3}']);
    panel.handleMouse(mouse("wheel", 10, 5, { wheelDelta: 1 }));
    expect(panel.seen.log.at(-1)).toBe('{"do":"scroll","zone":"list","by":3}');
    panel.handleMouse(mouse("move", 4, 1));
    expect(panel.seen.hover).toBe("one");
    panel.handleMouse(mouse("move", 4, 30));
    expect(panel.seen.hover).toBeUndefined();
  });

  it("presses the control under a click, and takes focus on a press", () => {
    const { tui } = bench();
    const panel = new Probe(tui);
    panel.render(100);
    expect(panel.handleMouse(mouse("press", 4, 0))).toEqual({ handled: true, focus: true });
    expect(panel.handleMouse(mouse("click", 4, 0))).toEqual({ handled: true });
    expect(panel.seen.log).toEqual(['{"do":"press","hit":"zero"}']);
    // Nothing under the pointer: the click presses nothing.
    panel.handleMouse(mouse("click", 4, 30));
    expect(panel.seen.log).toHaveLength(1);
  });

  it("drags the divider to a width, captures the pointer, and lets go", () => {
    const { tui } = bench(160);
    const frame = sidebarFrame();
    const panel = new Probe(tui, frame);
    panel.render(100);
    expect(panel.handleMouse(mouse("press", 1, 3))).toEqual({ capture: true, focus: true });
    expect(panel.handleMouse(mouse("drag", 1, 3, { screenX: 100 }))).toEqual({
      handled: true,
      render: true,
    });
    expect(frame.width(160)).toBe(160 - 100 - 2);
    expect(panel.handleMouse(mouse("release", 1, 3, { screenX: 100 }))).toEqual({
      handled: true,
      render: true,
    });
    expect(panel.handleMouse(mouse("move", 1, 3))).toEqual({ handled: true, render: false });
  });

  it("clears hover when the pointer goes to the divider, and for a key", () => {
    const { tui } = bench();
    const panel = new Probe(tui);
    panel.render(100);
    panel.handleMouse(mouse("move", 4, 1));
    panel.handleMouse(mouse("move", 1, 1));
    expect(panel.seen.hover).toBeUndefined();
    panel.handleMouse(mouse("move", 4, 1));
    panel.handleInput("\x1b[B");
    expect(panel.seen.hover).toBeUndefined();
  });

  it("routes a key through the screen's key intent, and ctrl+c closes", () => {
    const { tui, renders } = bench();
    const panel = new Probe(tui);
    panel.render(100);
    panel.handleInput("\x1b[B");
    expect(panel.seen.log).toEqual(['{"do":"move","by":1}']);
    panel.handleInput("z");
    expect(renders.count).toBeGreaterThan(1);
    panel.handleInput("q");
    expect([panel.carried, panel.closed]).toEqual([1, 0]);
    panel.handleInput("\x03");
    expect([panel.carried, panel.closed]).toEqual([1, 1]);
  });

  it("drops every intent while a main action is under way, and ctrl+c still closes", () => {
    const { tui } = bench();
    const panel = new Probe(tui);
    panel.render(100);
    panel.busy = true;
    panel.handleInput("\x1b[B");
    panel.handleInput("q");
    panel.handleMouse(mouse("press", 3, 0));
    expect([panel.seen.log, panel.carried]).toEqual([[], 0]);
    panel.handleInput("\x03");
    expect(panel.closed).toBe(1);
    panel.busy = false;
    panel.handleInput("\x1b[B");
    expect(panel.seen.log).toEqual(['{"do":"move","by":1}']);
  });

  it("draws in the frame's width before its first render", () => {
    const { tui } = bench(160);
    const panel = new Probe(tui);
    panel.handleInput("z");
    expect(panel.rooms.at(-1)).toEqual({ width: 64, height: 34 });
  });
});

describe("OneLineBand", () => {
  const make = (show = true) => {
    const pressed: string[] = [];
    const seen: Array<string | undefined> = [];
    const band = new OneLineBand(
      theme,
      ({ hover }) => {
        seen.push(hover);
        return show ? line([span("note  "), span("Open", { hit: "x" })]) : undefined;
      },
      (hit) => pressed.push(hit),
    );
    return { band, pressed, seen };
  };

  it("draws no row while there is no line", () => {
    expect(make(false).band.render(40)).toEqual([]);
  });

  it("paints a line on one row", () => {
    expect(make().band.render(40)).toHaveLength(1);
  });

  it("sets hover over a control and clears it off one", () => {
    const { band, seen } = make();
    band.render(40);
    expect(band.handleMouse(mouse("move", 7, 0))).toEqual({ handled: true, render: true });
    band.render(40);
    expect(seen.at(-1)).toBe("x");
    expect(band.handleMouse(mouse("move", 7, 0))).toBeUndefined();
    expect(band.handleMouse(mouse("move", 1, 0))).toEqual({ handled: true, render: true });
    band.render(40);
    expect(seen.at(-1)).toBeUndefined();
  });

  it("presses on a left click on a control, and is handled from the press on", () => {
    const { band, pressed } = make();
    band.render(40);
    expect(band.handleMouse(mouse("press", 7, 0))).toEqual({ handled: true });
    expect(pressed).toEqual([]);
    expect(band.handleMouse(mouse("click", 7, 0))).toEqual({ handled: true });
    expect(pressed).toEqual(["x"]);
    expect(band.handleMouse(mouse("click", 1, 0))).toBeUndefined();
    expect(band.handleMouse(mouse("click", 7, 0, { button: "right" }))).toBeUndefined();
    expect(pressed).toEqual(["x"]);
  });
});
