// What the Notes tab's views share: where its marks are drawn from, and its sizes. Pure: the
// specs work out where to press from these, so a size the views use is named here.

export type TabBadge = null | "dot" | number;

export interface TabBarItem {
  label: string;
  badge: TabBadge;
}

export interface TabBarMetrics {
  inset: number;
  pad: number;
  gap: number;
  side: number;
  text: number;
  boxed: boolean;
}

/** The app's own marks: chevrons, the spinner and the search lens are drawn from here. */
export const ICON = (name: string): string => `mods/workspace-chrome/${name}.svg`;
/** This tab's own: a note, and an HTML note. */
export const OWN = (name: string): string => `mods/notes/${name}.svg`;
/** A row's mark, the gap after it, and how far a folder's children are set in under it. */
export const MARK = 12;
export const GAP = 6;
export const INDENT = 12;
/** Rows: a folder, a note, and a note with the matched line under it. */
export const DIR = 24;
export const ROW = 26;
export const ROW_HIT = 40;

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
 * Without the tabs' badges to measure, the tab bar is set compact below this panel width. With
 * them (`tabBar`'s `items`), it is set compact when the boxed set does not fit.
 */
export const NARROW = 330;
/** A tab of the boxed set: its label and badge, side padding included. */
const boxedWidth = (label: string, badge: TabBadge): number =>
  10 +
  Math.ceil(label.length * 6.5) +
  (badge === null ? 0 : badge === "dot" ? 10 : 6 + String(badge).length * 7);
/**
 * The tab bar's measures at a panel width: its inset, its padding, the gap between tabs, a tab's
 * side padding, the label's size and a badge's box. Compact when the boxed set of `items`
 * (`{ label, badge }` for each tab) does not fit the panel: the six labels and their badges take
 * 262 px at 280 px with two-digit numbers, where the boxed set needs 343.
 */
export const tabBar = (panel = 368, items?: readonly TabBarItem[]): TabBarMetrics => {
  const fits = items
    ? items.reduce((sum, item) => sum + boxedWidth(item.label, item.badge), 0) +
        TAB_GAP * (items.length - 1) +
        2 * TAB_PAD <=
      panel - 2 * TAB_INSET
    : panel >= NARROW;
  return fits
    ? { inset: TAB_INSET, pad: TAB_PAD, gap: TAB_GAP, side: 5, text: 12, boxed: true }
    : { inset: 4, pad: 2, gap: 0, side: 2, text: 11, boxed: false };
};

/**
 * A tab's width, fixed so that it can be pressed by number: its label, and its badge (a dot, a
 * number, or nothing) after it.
 */
export const tabWidth = (
  label: string,
  badge: TabBadge = null,
  panel = 368,
  items?: readonly TabBarItem[],
): number => {
  const bar = tabBar(panel, items);
  if (!bar.boxed)
    return (
      2 * bar.side +
      Math.ceil(label.length * 6) +
      (badge === null ? 0 : badge === "dot" ? 8 : 4 + String(badge).length * 6)
    );
  return boxedWidth(label, badge);
};

/** The floating reader's window name; its size and place come from `readerBox` (readers/contents.pure.ts). */
export const READER = { key: "notes-reader" } as const;
/** The docked reader's card: its corner. */
export const DOCK_RADIUS = 10;
/** What the reader's contents button says, by whether the panel is open. */
export const contentsHint = (open: boolean): string =>
  open ? "Hide the contents" : "Show the contents";
/** The reader's width below which its header has icons for Edit, Float and Close: title and labels need this much. */
export const LABELS_NEED = 560;
/** The reader's header, and the inset of its body under it. */
export const READER_HEAD = 40;
export const READER_PAD = { x: 20, y: 12 } as const;

const TYPE_ICONS: Readonly<Record<string, string>> = {
  plan: "plan",
  report: "report",
  source: "report",
  idea: "idea",
  finding: "idea",
  fix: "fix",
};

/** A type's mark in a list: a plan's, a report's, an idea's, a doc fix's, or a plain note's. */
export const TYPE_ICON = (type: string): string => OWN(`type-${TYPE_ICONS[type] ?? "note"}`);
/** A row in Recent: its title line and its detail line. */
export const RECENT_ROW = 52;
/** A group's heading in a list: more space above it than below. */
export const GROUP_HEAD = 38;
/** A filter chip, and the width its lines are laid out in: the panel's 280 px minimum, less its inset. */
export const CHIP = 22;
export const FILTER_WIDTH = 260;
/** A report row: its padding, a title line, the summary's two lines, the facts line, the gap between parts and after the row. */
export const REPORT_PAD = 10;
export const REPORT_LINE = 20;
export const REPORT_SUMMARY = 34;
export const REPORT_META = 16;
export const REPORT_GAP = 3;
export const REPORT_AFTER = 9;
/** A report's row with a title of one line and no summary: what the specs press by. */
export const REPORT_ROW = 2 * REPORT_PAD + REPORT_LINE + REPORT_GAP + REPORT_META + REPORT_AFTER;
/** The lines of a claim a row in Fixes shows, of 17 px each: the rest is cut. */
export const CLAIM_LINES = 3;

/** The text styles every list shares: a title, a detail line, a group's heading, a report's title. */
export const TITLE_SIZE = 14;
export const DETAIL_SIZE = 12;
export const HEAD_SIZE = 12;
export const REPORT_TITLE_SIZE = 15;
/** A row's frame: its side padding, the gap between its parts and its corner. */
export const ROW_PAD = 10;
export const ROW_GAP = 10;
/** The selection mark at a row's left. */
export const MARK_SIZE = 16;
export const ROW_RADIUS = 8;
/** A group's heading: the space above it and the space below it, and the gap to its line. */
export const HEAD_TOP = 16;
export const HEAD_BOTTOM = 6;
export const HEAD_GAP = 10;
/** The scroll area a list sits in: its side and bottom padding. */
export const AREA_PAD = { x: 10, top: 0, bottom: 6 } as const;
/** The space under a large row in Plans. */
export const BIG_GAP = 6;
/** A row in Ideas: its padding, a title line, the status line under it, and the size column. */
export const IDEA_PAD = 6;
export const IDEA_LINE = 18;
export const IDEA_WORD = 16;
/** The size's column at a row's right, and the room a plain file takes above it to stand apart. */
export const IDEA_SIZE = 46;
export const IDEA_APART = 10;
/** An item's row of one line and no status: what the specs press by. */
export const IDEA_ROW_PLAIN = 2 * IDEA_PAD + IDEA_LINE;

/** A search result: title, the matching line, where it is; and without a line, title and where. */
export const SEARCH_ROW_LINE = 72;
export const SEARCH_ROW_PLAIN = 52;
