// The floating reader's window: one over the terminal, opened by a press in any list and replaced
// by the next. It is a copy of this mod of its own (`props().reader`) with the whole life cycle of
// one here: `init` watches the note it was opened for, `render` frames the reader (`reader.ts`), and
// `close` is Herdr's hook when the window goes. `main.ts` hands a copy with `props().reader` to it.
//
// Its size and place come from the space the terminal area has (`readerBox`). Herdr reopens a keyed
// window where it was last dragged, whatever size the app's window has now: the key carries that
// size, and when the app's window changes size the window is opened again under the new one.
import type { AsyncContext, Context, Element } from "gpui-kit";
import { ScrollHandle, v_flex } from "gpui-base";
import { checking, closeOverlay, props } from "herdr";
import type { ReadableTheme } from "./colors.pure.ts";
import type { Said } from "./controller.ts";
import { dockReader, restorePlace } from "./dock.ts";
import type Notes from "./main.ts";
import type { CopyLifecycle } from "./main.ts";
import { noticeFocus } from "./paste.ts";
import { floating, type ReaderNote } from "./reader-state.ts";
import { drawReader } from "./reader.ts";
import { mustRefit, readerBox } from "./readers/contents.pure.ts";
import { ICON } from "./ui.ts";
import { appSize, placeWindow as place } from "./where.ts";

/** How often the window looks at the note it shows: new words are drawn within this. */
const WATCH = 250;
/**
 * Opens `note` in the floating reader, replacing what it showed; the keyboard stays where it is.
 * @param view The copy that was pressed: its `reader()` steps and `spawnFor`, and its panel's
 *   width (`panelWidth`), which the terminal area is what is left of.
 */
export function openFloating(view: Notes, note: ReaderNote, cx: Context): void {
  if (view.panelWidth) floating.panel = view.panelWidth;
  view.reader().open(view.spawnFor(cx), floating, note);
  const { previous } = place();
  // A window left from another size of the app's window: its own key would not replace it.
  if (previous && previous !== floating.id) closeOverlay(previous);
}

/** Closes the window `view` is, and drops what it showed. */
function closeWindow(view: Notes): void {
  view.reader().drop(floating, view.record);
  const id = (props() as { overlay?: string } | null)?.overlay;
  if (id) closeOverlay(id);
}

/** The window opened again for the app's window's new size: the same note, in a window that fits. */
function refit(view: Notes): void {
  view.refitting = true;
  const mine = (props() as { overlay?: string } | null)?.overlay;
  place();
  if (mine && mine !== floating.id) closeOverlay(mine);
}

/** The window as a kind of copy of the mod: what `main.ts` calls for a copy with `props().reader`. */
export const readerWindow: CopyLifecycle = {
  init(view: Notes, cx: AsyncContext): void {
    view.cx = cx;
    // The note this window was opened for: a later one is the next window's, and is not dropped
    // when this one goes.
    view.record = floating.reader;
    view.seen = -1;
    const bodyScroll = ScrollHandle.new();
    view.bodyScroll = bodyScroll;
    // A reader that came back from a dock that got too narrow says so, once.
    const saying: { said: Said | null } = { said: view.record?.notice ?? null };
    view.saying = saying;
    if (view.record) view.record.notice = null;
    const placed = floating.placed ?? appSize();
    view.width = readerBox(placed, floating.panel ? { panel: floating.panel } : {}).width;
    view.placed = placed;
    let sizeAt = { size: placed, since: Date.now() };
    view.sizeAt = sizeAt;
    /** Another note in this reader, from the contents panel: the window stays, the text starts over. */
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
      const record = view.record;
      // Even when the first draw was the one stopped: this timer was started in `init`.
      view.mend(tickCx, `${record?.note.id}|${record?.version}`);
      if (!record || floating.reader !== record) {
        // Gone or closed: this window goes. Replaced: Herdr closes it for the next one.
        if (!floating.reader) closeWindow(view);
        return;
      }
      const size = appSize();
      if (
        Math.round(size.width) !== Math.round(sizeAt.size.width) ||
        size.height !== sizeAt.size.height
      ) {
        sizeAt = { size, since: Date.now() };
        view.sizeAt = sizeAt;
      }
      if (!view.refitting && mustRefit(placed, size, Date.now() - sizeAt.since)) {
        refit(view);
        return;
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
        width: view.width ?? 1000,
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
  close(view: Notes): void {
    // Opened again for a new size, or moved to the dock: the note lives on where it goes.
    if (view.refitting || view.moving) return;
    view.reader().drop(floating, view.record);
  },
};
