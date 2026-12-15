// The Notes tab's lists, in the order the tab bar draws them: the registry, and nothing else. Each
// names its list module (the view, in `lists/<id>.js`, wired in `lists/index.js`; its pure part in
// `lists/<id>.pure.js`), the slice of the panel's state it keeps across redraws (`createPanel()`
// holds one per tab, at `panel.tabs[id]`), and what its tab shows after the label. `shown: false` is
// a list not built yet: it is neither drawn nor chosen. Pure, so the controller and specs import it.

/**
 * What a tab shows after its label: a dot, a number, or nothing. `notes` is `shared("notes")`.
 * @typedef {(cx: { shown: object | null, notes: object | null }) => null | "dot" | number} Badge
 */
/** @typedef {{ id: string, label: string, shown: boolean, slice: () => Record<string, unknown>, badge?: Badge }} Tab */

/** @type {Tab[]} */
export const TABS = [
  { id: "recent", label: "Recent", shown: false, slice: () => ({ cursor: null }) },
  { id: "plans", label: "Plans", shown: false, slice: () => ({ cursor: null, folded: [] }) },
  { id: "reports", label: "Reports", shown: true, slice: () => ({ cursor: null }) },
  { id: "ideas", label: "Ideas", shown: false, slice: () => ({ cursor: null, folded: [] }) },
  { id: "fixes", label: "Fixes", shown: false, slice: () => ({ cursor: null }) },
  { id: "files", label: "Files", shown: true, slice: () => ({ opened: [], cursor: null }) },
];

/** The lists the tab bar draws. */
export const shownTabs = () => TABS.filter((tab) => tab.shown);

/** The list a panel opens on: the first one drawn. */
export const firstTab = () => shownTabs()[0]?.id ?? "files";

/** A fresh slice for every list, folds closed and nothing selected. */
export const slices = () => Object.fromEntries(TABS.map((tab) => [tab.id, tab.slice()]));

/** The tab a panel shows: its own choice while that list is drawn, else the first. */
export const tabOf = (panel) =>
  shownTabs().some((tab) => tab.id === panel.tab) ? panel.tab : firstTab();

/** What `tab` shows after its label now. */
export const badgeOf = (tab, cx) => tab.badge?.(cx) ?? null;
