// The docked reader: the layout's `notes-dock` block (hidden until shown) beside the terminal, the
// same reader as the floating window and the same note (`floating.reader`), in the mode used last.
// Docked there is no window to drag, so text is selected and copied by mouse. Dock and Float move
// the one reader between the two, keeping the note and the section at the top; Close gives the
// terminal its width back and leaves the mode docked.
//
// It is a copy of this mod of its own (`props().dock`), shaped as `window.ts`'s `readerWindow`.
import type { AsyncContext, Context, Element } from "gpui-kit";
import { ScrollHandle, v_flex } from "gpui-base";
import { checking, closeOverlay, focused, props, run } from "herdr";
import type { ReadableTheme } from "./colors.pure.ts";
import {
  DOCK,
  TERMINAL_MIN,
  dockPlan,
  terminalWidth,
  topSection,
  type DockPlan,
} from "./dock.pure.ts";
import type Notes from "./main.ts";
import type { CopyLifecycle } from "./main.ts";
import { noticeFocus } from "./paste.ts";
import { floating, place, setMode, type ReaderNote } from "./reader-state.ts";
import { drawReader } from "./reader.ts";
import { outlineOf, scrollToSection } from "./readers/contents.ts";
import { arrangeOf } from "./readers/index.ts";
import { DOCK_RADIUS, ICON } from "./ui.ts";
import { appSize, node, panelNow, placeWindow } from "./where.ts";

const WATCH = 250;

/** Whether the dock block is shown now. */
const shown = (): boolean => {
  const block = node(DOCK.id);
  return block !== null && block.hidden !== true;
};

/** What Dock would do now: the plan for this app window and the layout. */
export const planNow = (): DockPlan =>
  dockPlan(appSize(), {
    panel: panelNow(),
    wanted: place.width ?? DOCK.width,
    hasBlock: Boolean(node(DOCK.id)),
  });

/** Opens the dock at `width`, unless it is open: an open one keeps the width it was dragged to. */
function openDock(width: number): void {
  if (shown()) return;
  run("layout.resize", { id: DOCK.id, px: width });
  run("layout.show", { id: DOCK.id });
}

/** Opens `note` in the dock, replacing what it showed. False when the dock can't open here and now. */
export function openDocked(view: Notes, note: ReaderNote, cx: Context): boolean {
  const plan = planNow();
  if (!plan.ok) return false;
  if (view.panelWidth) floating.panel = view.panelWidth;
  view.reader().open(view.spawnFor(cx), floating, note);
  openDock(plan.width);
  return true;
}

/** Remembers the section at the top of `view`'s body in the note's record, for the next copy to show. */
function rememberPlace(view: Notes): void {
  const record = view.record;
  const text = record?.body && "text" in record.body ? record.body.text : undefined;
  if (!record || !text || !view.bodyScroll) return;
  const { sections } = outlineOf(text, arrangeOf(record.note));
  const scroll = view.bodyScroll;
  record.restore = topSection(
    sections,
    scroll.offset().y,
    scroll.content_size().height,
    text.length,
  );
}

/** Scrolls to the section a move left at the top, once the note's words are drawn. */
export function restorePlace(view: Notes, cx: Context): void {
  const record = view.record;
  if (record?.restore == null || !record.body || !("text" in record.body) || !record.body.text)
    return;
  const { sections } = outlineOf(record.body.text, arrangeOf(record.note));
  const at = record.restore;
  record.restore = null;
  scrollToSection(view, sections.length, at, cx);
}

/** The keyboard goes back to the terminal that had it: a press in the reader took it. */
const keysToTerminal = (terminal: string | null | undefined): void => {
  if (terminal) run("pane.focus", { terminal });
};

/** Dock, from the floating window `view`: says in words where it can't, and then moves nothing. */
export function dockReader(view: Notes, cx: Context): void {
  const plan = planNow();
  if (!plan.ok) {
    if (view.saying) view.saying.said = { text: plan.text, warn: true };
    cx.notify();
    return;
  }
  const terminal = focused()?.terminal;
  rememberPlace(view);
  setMode("docked");
  openDock(plan.width);
  view.moving = true;
  const id = (props() as { overlay?: string } | null)?.overlay;
  if (id) closeOverlay(id);
  keysToTerminal(terminal);
}

/** Float, from the dock; `notice` says why when the dock did it itself. */
function floatReader(view: Notes, notice: string | null = null): void {
  const terminal = focused()?.terminal;
  rememberPlace(view);
  if (notice && view.record) view.record.notice = { text: notice, warn: true };
  setMode("floating");
  run("layout.hide", { id: DOCK.id });
  placeWindow();
  keysToTerminal(terminal);
}

/** Close, in the dock: the note is dropped and the terminal has its width back; the mode stays docked. */
function closeDock(view: Notes): void {
  view.reader().drop(floating, view.record);
  view.record = null;
  run("layout.hide", { id: DOCK.id });
}

export const readerDock: CopyLifecycle = {
  init(view: Notes, cx: AsyncContext): void {
    view.cx = cx;
    view.record = floating.reader;
    view.seen = -1;
    const bodyScroll = ScrollHandle.new();
    view.bodyScroll = bodyScroll;
    const saying = { said: null };
    view.saying = saying;
    view.width = 0;
    let sizeAt = { size: appSize(), since: Date.now() };
    view.sizeAt = sizeAt;
    view.navigate = (note, navCx) => {
      // What was said of the note before is not said of this one.
      saying.said = null;
      view.reader().open(view.spawnFor(navCx), floating, note);
      view.record = floating.reader;
      view.seen = -1;
      bodyScroll.scroll_to_item(0);
      navCx.notify();
    };
    if (checking()) return;
    cx.timer.every(WATCH, (tickCx) => {
      const record = floating.reader;
      view.mend(tickCx, `${record?.note.id}|${record?.version}|${place.mode}`);
      if (!record || place.mode !== "docked") {
        // Nothing to show, or the reader is floating: a dock a saved click left open closes.
        if (shown()) run("layout.hide", { id: DOCK.id });
        view.record = null;
        return;
      }
      if (view.record !== record) {
        view.record = record;
        saying.said = null;
        view.seen = -1;
        bodyScroll.scroll_to_item(0);
      }
      // A window that got too narrow for the terminal to keep its least: float, say why.
      const size = appSize();
      if (
        Math.round(size.width) !== Math.round(sizeAt.size.width) ||
        size.height !== sizeAt.size.height
      ) {
        sizeAt = { size, since: Date.now() };
        view.sizeAt = sizeAt;
      }
      const width = view.width ?? 0;
      if (
        width > 0 &&
        Date.now() - sizeAt.since >= 500 &&
        terminalWidth(size, { panel: panelNow(), dock: width }) < TERMINAL_MIN - 2
      ) {
        floatReader(view, "The window got too narrow for the dock, so the reader floats again.");
        return;
      }
      if (place.width !== width && width >= DOCK.min - 20 && shown()) {
        place.width = width;
        place.save?.();
      }
      noticeFocus();
      restorePlace(view, tickCx);
      view.reader().watch(view.spawnFor(tickCx), floating);
      if (record.version !== view.seen) {
        view.seen = record.version;
        tickCx.notify();
      }
    });
  },

  render(view: Notes, t: ReadableTheme): Element {
    const record = view.record;
    if (!record || floating.reader !== record || place.mode !== "docked")
      return v_flex().size_full().bg(t.background);
    // The card of `design/reader-docked.png`: rounded, with a line round it, lifted off the canvas
    // the block sits on. The floating window has Herdr's own frame, which a dock block lacks.
    return v_flex()
      .size_full()
      .bg(t.canvas)
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .rounded(DOCK_RADIUS)
          .overflow_hidden()
          .border_1()
          .border_color(t.selected)
          .child(
            drawReader(
              view,
              t,
              {
                note: record.note,
                body: record.body,
                path: record.path,
                groups: record.groups,
                where: { root: record.root, shelf: record.shelf, memory: record.memory },
              },
              {
                mode: "docked",
                width: view.width ?? 0,
                actions: [
                  {
                    id: "notes-reader-float",
                    label: "Float",
                    icon: ICON("square"),
                    tooltip: "Over the terminal",
                    run: () => floatReader(view),
                  },
                  {
                    id: "notes-dock-close",
                    label: "Close",
                    icon: ICON("x"),
                    run: () => closeDock(view),
                  },
                ],
              },
            ),
          ),
      )
      .on_size_change((size) => {
        view.width = Math.round(size.width);
      });
  },

  close(): void {},
};
