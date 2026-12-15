// Where the reader can be, for the two places that open it (`window.js`, `dock.js`): the app
// window's size, the layout's nodes, and the floating window's opening.
import { closeOverlay, layout, openOverlay } from "herdr";
import { floating } from "./reader-state.js";
import { readerBox, windowKey } from "./readers/contents.pure.js";
import { READER } from "./ui.js";

/** What the app's window is taken to be where Herdr can't say (`herdr-app check`). */
const FALLBACK = { width: 1480, height: 920 };

/** The app's window's size now, in px. */
export const appSize = () => {
  const size = globalThis.window?.viewport_size?.();
  return size?.width > 0 && size?.height > 0 ? size : FALLBACK;
};

/** The layout's node `id` (as written, with the person's clicks), or null: an older layout lacks the dock. */
export function node(id, at = layout()) {
  if (at?.id === id) return at;
  for (const child of at?.children ?? []) {
    const found = node(id, child);
    if (found) return found;
  }
  return null;
}

/** The side panel's width now: 0 while it is closed, else what it was last seen at. */
export const panelNow = () => (node("panel")?.hidden ? 0 : (floating.panel ?? undefined));

/** Opens the floating window for the app's window as it is now, replacing an open one of any other key. */
export function placeWindow() {
  const size = appSize();
  const box = readerBox(size, floating.panel ? { panel: floating.panel } : {});
  const previous = floating.id;
  floating.placed = size;
  floating.id = openOverlay({
    mod: "notes",
    kind: "window",
    key: windowKey(READER.key, size),
    at: { x: box.x, y: box.y },
    width: box.width,
    height: box.height,
    props: { reader: true },
  });
  return { previous, box };
}

export { closeOverlay };
