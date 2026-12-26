// Where the reader can be, for the two places that open it (`window.ts`, `dock.ts`): the app
// window's size, the layout's nodes, and the floating window's opening.
import { closeOverlay, layout, openOverlay } from "herdr";
import { findNode, type LayoutNode } from "../../shared/layout.ts";
import { floating } from "./reader-state.ts";
import { readerBox, windowKey, type Box, type WindowSize } from "./readers/contents.pure.ts";
import { READER } from "./ui.ts";

export type { Box, LayoutNode, WindowSize };

export interface PlacedWindow {
  previous: string | null;
  box: Box;
}

interface FloatingWindowState {
  id: string | null;
  placed: WindowSize | null;
  panel: number | null;
}

const state: FloatingWindowState = floating;

/** What the app's window is taken to be where Herdr can't say (`herdr-app check`). */
const FALLBACK: WindowSize = { width: 1480, height: 920 };

/** The app's window's size now, in px. */
export const appSize = (): WindowSize => {
  const size = globalThis.window?.viewport_size?.();
  return size && size.width > 0 && size.height > 0 ? size : FALLBACK;
};

/** The layout's node `id` (as written, with the person's clicks), or null: an older layout lacks the dock. */
export function node(id: string, at: unknown = layout()): LayoutNode | null {
  return findNode(at, id);
}

/** The side panel's width now: 0 while it is closed, else what it was last seen at. */
export const panelNow = (): number | undefined =>
  node("panel")?.hidden ? 0 : (state.panel ?? undefined);

/** Opens the floating window for the app's window as it is now, replacing an open one of any other key. */
export function placeWindow(): PlacedWindow {
  const size = appSize();
  const box = readerBox(size, state.panel ? { panel: state.panel } : {});
  const previous = state.id;
  state.placed = size;
  state.id = openOverlay({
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
