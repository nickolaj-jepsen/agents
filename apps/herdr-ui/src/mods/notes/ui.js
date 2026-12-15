// What the Notes tab's views share: where its marks are drawn from, and its sizes. Pure: the
// specs work out where to press from these, so a size the views use is named here.

/** The app's own marks: chevrons, the spinner and the search lens are drawn from here. */
export const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
/** This tab's own: a note, and an HTML note. */
export const OWN = (name) => `mods/notes/${name}.svg`;
/** A row's mark, the gap after it, and how far a folder's children are set in under it. */
export const MARK = 12;
export const GAP = 6;
export const INDENT = 12;
/** Rows: a folder, a note, and a note with the matched line under it. */
export const DIR = 24;
export const ROW = 26;
export const ROW_HIT = 40;
/** A report's row in the Reports list. */
export const REPORT_ROW = 44;

/** The panel's rows above a list, top down: heading, search field, tab bar, the list's inset. */
export const HEADER = 38;
export const SEARCH_TOP = 8;
export const SEARCH_ROW = 30;
export const TAB_TOP = 6;
export const TAB_BAR = 30;
export const LIST_PAD = 6;
/** Where a list's first row starts, below the top of the panel's body. */
export const LIST_TOP = HEADER + SEARCH_TOP + SEARCH_ROW + TAB_TOP + TAB_BAR + LIST_PAD;
/** Where the search field's middle is, below the top of the panel's body. */
export const SEARCH_MID = HEADER + SEARCH_TOP + SEARCH_ROW / 2;
/** The tab bar: its inset from the panel's edge and its own padding, and the gap between tabs. */
export const TAB_INSET = 10;
export const TAB_PAD = 3;
export const TAB_GAP = 2;

/**
 * A tab's width, fixed so that it can be pressed by number: its label, and its badge (a dot, a
 * number, or nothing) after it.
 * @param {string} label
 * @param {null | "dot" | number} [badge]
 */
export const tabWidth = (label, badge = null) =>
  16 +
  label.length * 7 +
  (badge === null ? 0 : badge === "dot" ? 10 : 6 + String(badge).length * 7);

/** The floating reader: its window's key and share of the app's window, the first time it opens. */
export const READER = { key: "notes-reader", width: 0.5, height: 0.8 };
/** The reader's header, and the inset of its body under it. */
export const READER_HEAD = 40;
export const READER_PAD = { x: 20, y: 12 };
