// What the Notes tab's views share: where its marks are drawn from, and the rows' sizes.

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
/** The tab bar under the search field. */
export const TAB_BAR = 30;
/** A report's row in the Reports list. */
export const REPORT_ROW = 44;
