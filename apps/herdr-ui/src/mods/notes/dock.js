// The docked reader: the layout's `notes-dock` block (hidden until shown) beside the terminal, the
// same reader as the floating window and the same note (`floating.reader`), in the mode used last.
// Docked there is no window to drag, so text is selected and copied by mouse. Dock and Float move
// the one reader between the two, keeping the note and the section at the top; Close gives the
// terminal its width back and leaves the mode docked.
//
// It is a copy of this mod of its own (`props().dock`), shaped as `window.js`'s `readerWindow`.
import { ScrollHandle, v_flex } from "gpui-base";
import { checking, closeOverlay, focused, props, run } from "herdr";
import { DOCK, TERMINAL_MIN, dockPlan, terminalWidth, topSection } from "./dock.pure.js";
import { floating, place, setMode } from "./reader-state.js";
import { drawReader } from "./reader.js";
import { outlineOf, scrollToSection } from "./readers/contents.js";
import { readerOf } from "./readers/index.js";
import { appSize, node, panelNow, placeWindow } from "./where.js";
import { noticeFocus } from "./paste.js";
import { DOCK_RADIUS, ICON } from "./ui.js";

const WATCH = 250;

/** Whether the dock block is shown now. */
const shown = () => {
  const block = node(DOCK.id);
  return Boolean(block) && block.hidden !== true;
};

/** What Dock would do now: the plan for this app window and the layout. */
export const planNow = () =>
  dockPlan(appSize(), {
    panel: panelNow(),
    wanted: place.width ?? DOCK.width,
    hasBlock: Boolean(node(DOCK.id)),
  });

/** Opens the dock at `width`, unless it is open: an open one keeps the width it was dragged to. */
function openDock(width) {
  if (shown()) return;
  run("layout.resize", { id: DOCK.id, px: width });
  run("layout.show", { id: DOCK.id });
}

/** Opens `note` in the dock, replacing what it showed. False when the dock can't open here and now. */
export function openDocked(view, note, cx) {
  const plan = planNow();
  if (!plan.ok) return false;
  if (view.panelWidth) floating.panel = view.panelWidth;
  view.reader().open(view.spawnFor(cx), floating, note);
  openDock(plan.width);
  return true;
}

/** Remembers the section at the top of `view`'s body in the note's record, for the next copy to show. */
function rememberPlace(view) {
  const record = view.record;
  const text = record?.body?.text;
  if (!text || !view.bodyScroll) return;
  const { sections } = outlineOf(text, readerOf(record.note).arrange);
  const scroll = view.bodyScroll;
  record.restore = topSection(
    sections,
    scroll.offset().y,
    scroll.content_size().height,
    text.length,
  );
}

/** Scrolls to the section a move left at the top, once the note's words are drawn. */
export function restorePlace(view, cx) {
  const record = view.record;
  if (record?.restore == null || !record.body?.text) return;
  const { sections } = outlineOf(record.body.text, readerOf(record.note).arrange);
  const at = record.restore;
  record.restore = null;
  scrollToSection(view, sections.length, at, cx);
}

/** The keyboard goes back to the terminal that had it: a press in the reader took it. */
const keysToTerminal = (terminal) => {
  if (terminal) run("pane.focus", { terminal });
};

/** Dock, from the floating window `view`: says in words where it can't, and then moves nothing. */
export function dockReader(view, cx) {
  const plan = planNow();
  if (!plan.ok) {
    view.saying.said = { text: plan.text, warn: true };
    cx.notify();
    return;
  }
  const terminal = focused()?.terminal;
  rememberPlace(view);
  setMode("docked");
  openDock(plan.width);
  view.moving = true;
  const id = props()?.overlay;
  if (id) closeOverlay(id);
  keysToTerminal(terminal);
}

/** Float, from the dock; `notice` says why when the dock did it itself. */
function floatReader(view, cx, notice = null) {
  const terminal = focused()?.terminal;
  rememberPlace(view);
  if (notice && view.record) view.record.notice = { text: notice, warn: true };
  setMode("floating");
  run("layout.hide", { id: DOCK.id });
  placeWindow();
  keysToTerminal(terminal);
}

/** Close, in the dock: the note is dropped and the terminal has its width back; the mode stays docked. */
function closeDock(view) {
  view.reader().drop(floating, view.record);
  view.record = null;
  run("layout.hide", { id: DOCK.id });
}

export const readerDock = {
  init(view, cx) {
    view.cx = cx;
    view.record = floating.reader;
    view.seen = -1;
    view.bodyScroll = ScrollHandle.new();
    view.saying = { said: null };
    view.width = 0;
    view.sizeAt = { size: appSize(), since: Date.now() };
    view.navigate = (note, cx) => {
      // What was said of the note before is not said of this one.
      view.saying.said = null;
      view.reader().open(view.spawnFor(cx), floating, note);
      view.record = floating.reader;
      view.seen = -1;
      view.bodyScroll.scroll_to_item(0);
      cx.notify();
    };
    if (checking()) return;
    cx.timer.every(WATCH, (cx) => {
      const record = floating.reader;
      view.mend(cx, `${record?.note.id}|${record?.version}|${place.mode}`);
      if (!record || place.mode !== "docked") {
        // Nothing to show, or the reader is floating: a dock a saved click left open closes.
        if (shown()) run("layout.hide", { id: DOCK.id });
        view.record = null;
        return;
      }
      if (view.record !== record) {
        view.record = record;
        view.saying.said = null;
        view.seen = -1;
        view.bodyScroll.scroll_to_item(0);
      }
      // A window that got too narrow for the terminal to keep its least: float, say why.
      const size = appSize();
      if (
        Math.round(size.width) !== Math.round(view.sizeAt.size.width) ||
        size.height !== view.sizeAt.size.height
      )
        view.sizeAt = { size, since: Date.now() };
      if (
        view.width > 0 &&
        Date.now() - view.sizeAt.since >= 500 &&
        terminalWidth(size, { panel: panelNow(), dock: view.width }) < TERMINAL_MIN - 2
      ) {
        floatReader(
          view,
          cx,
          "The window got too narrow for the dock, so the reader floats again.",
        );
        return;
      }
      if (place.width !== view.width && view.width >= DOCK.min - 20 && shown()) {
        place.width = view.width;
        place.save?.();
      }
      noticeFocus();
      restorePlace(view, cx);
      view.reader().watch(view.spawnFor(cx), floating);
      if (record.version !== view.seen) {
        view.seen = record.version;
        cx.notify();
      }
    });
  },

  render(view, t) {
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
                width: view.width,
                actions: [
                  {
                    id: "notes-reader-float",
                    label: "Float",
                    icon: ICON("square"),
                    tooltip: "Over the terminal",
                    run: (cx) => floatReader(view, cx),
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

  close() {},
};
