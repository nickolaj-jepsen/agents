// The floating reader's window: one over the terminal, opened by a press in any list and replaced
// by the next. It is a copy of this mod of its own (`props().reader`) with the whole life cycle of
// one here: `init` watches the note it was opened for, `render` frames the reader (`reader.js`), and
// `close` is Herdr's hook when the window goes. `main.js` hands a copy with `props().reader` to it.
import { v_flex } from "gpui-base";
import { checking, closeOverlay, openOverlay, props } from "herdr";
import { floating } from "./reader-state.js";
import { drawReader } from "./reader.js";
import { ICON, READER } from "./ui.js";

/** How often the window looks at the note it shows: new words are drawn within this. */
const WATCH = 250;

/**
 * Opens `note` in the floating reader, replacing what it showed; the keyboard stays where it is.
 * @param view The copy that was pressed: its `reader()` steps and `spawnFor`.
 */
export function openFloating(view, note, cx) {
  view.reader().open(view.spawnFor(cx), floating, note);
  openOverlay({
    mod: "notes",
    kind: "window",
    key: READER.key,
    width: READER.width,
    height: READER.height,
    props: { reader: true },
  });
}

/** Closes the window `view` is, and drops what it showed. */
function closeWindow(view) {
  view.reader().drop(floating, view.record);
  const id = props()?.overlay;
  if (id) closeOverlay(id);
}

/** The window as a kind of copy of the mod: what `main.js` calls for a copy with `props().reader`. */
export const readerWindow = {
  init(view, cx) {
    view.cx = cx;
    // The note this window was opened for: a later one is the next window's, and is not dropped
    // when this one goes.
    view.record = floating.reader;
    view.seen = -1;
    if (checking()) return;
    cx.timer.every(WATCH, (cx) => {
      const record = view.record;
      if (!record || floating.reader !== record) {
        // Gone or closed: this window goes. Replaced: Herdr closes it for the next one.
        if (!floating.reader) closeWindow(view);
        return;
      }
      view.reader().watch(view.spawnFor(cx), floating);
      if (record.version !== view.seen) {
        view.seen = record.version;
        cx.notify();
      }
    });
  },

  render(view, t) {
    const record = view.record;
    if (!record || floating.reader !== record) return v_flex().size_full().bg(t.background);
    return drawReader(
      view,
      t,
      { note: record.note, body: record.body, path: record.path },
      {
        still: true,
        actions: [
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
    view.reader().drop(floating, view.record);
  },
};
