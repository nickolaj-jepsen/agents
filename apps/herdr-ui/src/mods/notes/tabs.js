// The Notes tab's lists, in the order the tab bar draws them: the registry, and nothing else. Each
// names its list module (the view, in `lists/<id>.js`, wired in `lists/index.js`; its pure part in
// `lists/<id>.pure.js`), the slice of the panel's state it keeps across redraws (`createPanel()`
// holds one per tab, at `panel.tabs[id]`), and what its tab shows after the label. `shown: false` is
// a list not built yet: it is neither drawn nor chosen. Pure, so the controller and specs import it.

import { hiddenIn } from "./lists/fixes.act.js";
import { fixesKept, openCount } from "./lists/fixes.pure.js";
import { FOLDED, plansKept } from "./lists/plans.pure.js";

/**
 * What a tab shows after its label: a dot, a number, or nothing. `notes` is `shared("notes")`, `textOf` the catalogue's cached text of a note, `derive` and `memo` the catalogue's.
 * @typedef {(cx: { shown: object | null, notes: object | null, textOf?: (note: object) => string | undefined, derive?: <T>(note: any, name: string, fn: (text: string) => T) => T | undefined, memo?: <T>(name: string, deps: unknown[], fn: () => T) => T, entry?: (note: any) => any }) => null | "dot" | number} Badge
 */
/** @typedef {{ id: string, label: string, shown: boolean, slice: () => Record<string, unknown>, badge?: Badge }} Tab */

/** @type {Tab[]} */
export const TABS = [
  {
    id: "recent",
    label: "Recent",
    shown: true,
    slice: () => ({ cursor: null, type: null }),
    // Notes written since the repository was first seen; opening Recent clears it.
    badge: ({ notes }) => (notes?.badge > 0 ? "dot" : null),
  },
  {
    id: "plans",
    label: "Plans",
    shown: true,
    slice: () => ({ cursor: null, folded: [...FOLDED] }),
    // Plans with a parked or blocked step: waiting on the owner. Nothing at zero.
    badge: (cx) =>
      cx.shown && cx.textOf ? plansKept(/** @type {any} */ (cx))?.waiting || null : null,
  },
  { id: "reports", label: "Reports", shown: true, slice: () => ({ cursor: null }) },
  // No number: a count of undecided ideas would be a count of what the files do not say.
  {
    id: "ideas",
    label: "Ideas",
    shown: true,
    slice: () => ({ cursor: null, show: "open", chosen: {} }),
  },
  {
    id: "fixes",
    label: "Fixes",
    shown: true,
    slice: () => ({ cursor: null, chosen: {} }),
    // The open fixes the list draws, by docfix's own reading of the texts the catalogue has (not
    // those dismissed from here); nothing at zero, or while the list is still worked out.
    badge: (cx) => {
      const kept = cx.shown && cx.textOf ? fixesKept(/** @type {any} */ (cx)) : null;
      return kept ? openCount(kept, hiddenIn(/** @type {any} */ (cx.shown).shelf)) : null;
    },
  },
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

/**
 * The list the body draws: the tab chosen, or while a search's answer is drawn and the chosen list
 * doesn't draw one, the first list that does.
 * @param answers Whether a list draws a search's answer, by its id.
 * @param order The lists' ids, in the order the registry holds them.
 */
export function listShown(panel, searchState, answers, order = TABS.map((tab) => tab.id)) {
  const tab = tabOf(panel);
  if (searchState === "idle" || answers(tab)) return tab;
  return order.find(answers) ?? tab;
}
