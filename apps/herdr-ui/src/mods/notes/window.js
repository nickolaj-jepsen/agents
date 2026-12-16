// The floating reader's window: one over the terminal, opened by a press in any list and replaced
// by the next. It is a copy of this mod of its own (`props().reader`) with the whole life cycle of
// one here: `init` watches the note it was opened for, `render` frames the reader (`reader.js`), and
// `close` is Herdr's hook when the window goes. `main.js` hands a copy with `props().reader` to it.
//
// Its size and place come from the space the terminal area has (`readerBox`). Herdr reopens a keyed
// window where it was last dragged, whatever size the app's window has now: the key carries that
// size, and when the app's window changes size the window is opened again under the new one.
import { ScrollHandle, v_flex } from "gpui-base";
import { checking, closeOverlay, props } from "herdr";
import { floating } from "./reader-state.js";
import { dockReader, restorePlace } from "./dock.js";
import { appSize, placeWindow as place } from "./where.js";
import { drawReader } from "./reader.js";
import { mustRefit, readerBox } from "./readers/contents.pure.js";
import { noticeFocus } from "./paste.js";
import { ICON } from "./ui.js";

/** How often the window looks at the note it shows: new words are drawn within this. */
const WATCH = 250;
/**
 * Opens `note` in the floating reader, replacing what it showed; the keyboard stays where it is.
 * @param view The copy that was pressed: its `reader()` steps and `spawnFor`, and its panel's
 *   width (`panelWidth`), which the terminal area is what is left of.
 */
export function openFloating(view, note, cx) {
  if (view.panelWidth) floating.panel = view.panelWidth;
  view.reader().open(view.spawnFor(cx), floating, note);
  const { previous } = place();
  // A window left from another size of the app's window: its own key would not replace it.
  if (previous && previous !== floating.id) closeOverlay(previous);
}

/** Closes the window `view` is, and drops what it showed. */
function closeWindow(view) {
  view.reader().drop(floating, view.record);
  const id = props()?.overlay;
  if (id) closeOverlay(id);
}

/** The window opened again for the app's window's new size: the same note, in a window that fits. */
function refit(view) {
  view.refitting = true;
  const mine = props()?.overlay;
  place();
  if (mine && mine !== floating.id) closeOverlay(mine);
}

/** The window as a kind of copy of the mod: what `main.js` calls for a copy with `props().reader`. */
export const readerWindow = {
  init(view, cx) {
    view.cx = cx;
    // The note this window was opened for: a later one is the next window's, and is not dropped
    // when this one goes.
    view.record = floating.reader;
    view.seen = -1;
    view.bodyScroll = ScrollHandle.new();
    // A reader that came back from a dock that got too narrow says so, once.
    view.saying = { said: view.record?.notice ?? null };
    if (view.record) view.record.notice = null;
    view.width = readerBox(
      floating.placed ?? appSize(),
      floating.panel ? { panel: floating.panel } : {},
    ).width;
    view.placed = floating.placed ?? appSize();
    view.sizeAt = { size: view.placed, since: Date.now() };
    /** Another note in this reader, from the contents panel: the window stays, the text starts over. */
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
      const record = view.record;
      // Even when the first draw was the one stopped: this timer was started in `init`.
      view.mend(cx, `${record?.note.id}|${record?.version}`);
      if (!record || floating.reader !== record) {
        // Gone or closed: this window goes. Replaced: Herdr closes it for the next one.
        if (!floating.reader) closeWindow(view);
        return;
      }
      const size = appSize();
      if (
        Math.round(size.width) !== Math.round(view.sizeAt.size.width) ||
        size.height !== view.sizeAt.size.height
      )
        view.sizeAt = { size, since: Date.now() };
      if (!view.refitting && mustRefit(view.placed, size, Date.now() - view.sizeAt.since)) {
        refit(view);
        return;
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
    if (!record || floating.reader !== record || view.moving)
      return v_flex().size_full().bg(t.background);
    return drawReader(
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
        still: true,
        mode: "floating",
        width: view.width,
        actions: [
          {
            id: "notes-reader-dock",
            label: "Dock",
            icon: ICON("panel-right"),
            tooltip: "Beside the terminal",
            run: (cx) => dockReader(view, cx),
          },
          {
            id: "notes-window-close",
            label: "Close",
            icon: ICON("x"),
            run: () => closeWindow(view),
          },
        ],
      },
    );
  },

  /** Herdr's hook when the window goes, closed or replaced: only its own note is dropped. */
  close(view) {
    // Opened again for a new size, or moved to the dock: the note lives on where it goes.
    if (view.refitting || view.moving) return;
    view.reader().drop(floating, view.record);
  },
};
