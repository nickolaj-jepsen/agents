// The docked reader's sums, with no Herdr in them: whether the dock fits beside a terminal that
// keeps its least width, and which section a scrolled note shows at its top. The dock is the
// layout's `notes-dock` block (`layouts/nested.json`, hidden until shown).
import { FRAME } from "./readers/contents.pure.js";

/** The layout block's id, the width it opens at, and the narrowest and widest the layout allows. */
export const DOCK = { id: "notes-dock", width: 520, min: 360, max: 900 };
/** The least width the terminal keeps while the reader is docked. */
export const TERMINAL_MIN = 420;

/**
 * The terminal's width in an app window `width` px wide with the sidebar, the panel (0 when it is
 * closed) and the dock (0 when closed) taking theirs; each visible block has a gap beside it.
 * @param {{ width: number, height?: number }} win
 * @param {{ sidebar?: number, panel?: number, dock?: number }} [taken]
 */
export const terminalWidth = (
  { width },
  { sidebar = FRAME.sidebar, panel = FRAME.panel, dock = 0 } = {},
) =>
  width -
  FRAME.edge * 2 -
  sidebar -
  FRAME.gap -
  (panel ? panel + FRAME.gap : 0) -
  (dock ? dock + FRAME.gap : 0);

/**
 * Whether Dock can move the reader beside the terminal, and at what width: the `wanted` one (the
 * last width the person dragged it to), made narrower if the terminal would go under its least,
 * and refused, in words, where even the narrowest dock won't fit or the layout has no dock block.
 * @param {{ width: number, height?: number }} win
 * @param {{ sidebar?: number, panel?: number, wanted?: number, hasBlock?: boolean }} [now]
 * @returns {{ ok: true, width: number } | { ok: false, text: string }}
 */
export function dockPlan(win, { sidebar, panel, wanted = DOCK.width, hasBlock = true } = {}) {
  if (!hasBlock)
    return {
      ok: false,
      text: "This layout has no dock for the reader. Update the layout (a copy of nested.json needs the notes-dock block).",
    };
  const room = terminalWidth(win, { sidebar, panel }) - FRAME.gap - TERMINAL_MIN;
  if (room < DOCK.min)
    return {
      ok: false,
      text: `Not enough room to dock: the terminal keeps ${TERMINAL_MIN}px and the dock needs ${DOCK.min}px. Widen the window or close the side panel.`,
    };
  return { ok: true, width: Math.round(Math.max(DOCK.min, Math.min(wanted, DOCK.max, room))) };
}

/**
 * The index of the section at the top of a body scrolled `offset` px of `content`: the sections
 * (`sectionsOf`) are laid out by their words, so the share scrolled is the share of the text.
 * @param {{ offset: number }[]} sections
 * @param {number} total The note's length in characters.
 */
export function topSection(sections, offset, content, total) {
  if (!sections.length || !(content > 0) || !(offset > 0)) return 0;
  const at = Math.min(1, offset / content) * total;
  let found = 0;
  sections.forEach((section, i) => {
    if (section.offset <= at) found = i;
  });
  return found;
}
