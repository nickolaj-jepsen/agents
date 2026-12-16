// The panel's keys for the tabs and the reader (`keys.pure.js`), run from the panel's key handler
// after the search field and each list's own back and keys have been offered the key.
import { floating, place, toggleContents } from "./reader-state.js";
import { readerKey, tabKey } from "./keys.pure.js";
import { LISTS } from "./lists/index.js";
import { shownTabs, tabOf } from "./tabs.js";

/** Chooses the tab a key names; whether the key was one. */
export function takeTab(view, e) {
  // Results drawn over the tab: a key that changed the tab beneath would do nothing to see, and
  // leaving a list drops what it kept (Ideas' marks, Fixes' Undo).
  if (view.panel.query.trim()) return false;
  const ids = shownTabs().map((tab) => tab.id);
  const current = tabOf(view.panel);
  const id = tabKey(e.key, e.modifiers, ids, current);
  if (!id) return false;
  if (id !== current) {
    LISTS[current]?.leave?.(view);
    view.panel.tab = id;
  }
  return true;
}

/** Acts on the open reader for a key (`c`: its contents); whether the key was taken. */
export function takeReader(view, e) {
  const record = floating.reader;
  if (!record || readerKey(e.key, e.modifiers) !== "contents") return false;
  // The panel of the mode the note is drawn in: a dock that could not open leaves `place.mode` docked.
  toggleContents(floating.drawn ?? place.mode);
  record.version++; // the window and the dock draw again when the record moves on
  return true;
}

/** Closes the reader that is open: the window and the dock go when they see no note. */
export function closeReader(view) {
  const record = floating.reader;
  if (!record) return false;
  view.reader().drop(floating, record);
  return true;
}
