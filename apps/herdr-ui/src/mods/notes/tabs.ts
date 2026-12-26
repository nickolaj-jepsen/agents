// The Notes tab's lists, in the order the tab bar draws them: the registry, and nothing else. Each
// names its list module (the view, in `lists/<id>.ts`, wired in `lists/index.ts`; its pure part in
// `lists/<id>.pure.ts`), the slice of the panel's state it keeps across redraws (`createPanel()`
// holds one per tab, at `panel.tabs[id]`), and what its tab shows after the label. `shown: false` is
// a list not built yet: it is neither drawn nor chosen. Pure, so the controller and specs import it.

import { hiddenIn } from "./lists/fixes.act.ts";
import { fixesKept, openCount } from "./lists/fixes.pure.ts";
import type { IdeaView, Marks } from "./lists/ideas.pure.ts";
import { FOLDED, plansKept } from "./lists/plans.pure.ts";

export type TabId = "recent" | "plans" | "reports" | "ideas" | "fixes" | "files";

export type BadgeValue = null | "dot" | number;

export interface BadgeNotes {
  badge?: number;
}

export interface BadgeShown {
  key?: string;
  shelf?: string | null;
  groups?: readonly unknown[];
}

export interface BadgeContext {
  shown: BadgeShown | null;
  notes: BadgeNotes | null;
  textOf?: (note: never) => string | undefined;
  derive?: <T>(note: never, name: string, fn: (text: string) => T) => T | undefined;
  memo?: <T>(name: string, deps: unknown[], fn: () => T) => T | undefined;
  entry?: (note: never) => unknown;
}

/** What a tab shows after its label: a dot, a number, or nothing. */
export type Badge = (cx: BadgeContext) => BadgeValue;

export interface RecentSlice {
  cursor: string | null;
  type: string | null;
}

export interface PlansSlice {
  cursor: string | null;
  folded: string[];
}

export interface ReportsSlice {
  cursor: string | null;
}

export interface IdeasSlice {
  cursor: string | null;
  show: IdeaView;
  chosen: Marks;
}

export interface FixesSlice {
  cursor: string | null;
  chosen: Record<string, boolean>;
}

export interface FilesSlice {
  opened: string[];
  cursor: string | null;
  scrollTo?: string | null;
}

export interface TabSlices {
  recent: RecentSlice;
  plans: PlansSlice;
  reports: ReportsSlice;
  ideas: IdeasSlice;
  fixes: FixesSlice;
  files: FilesSlice;
}

export interface Tab {
  id: TabId;
  label: string;
  shown: boolean;
  slice: () => Record<string, unknown>;
  badge?: Badge;
}

export const TABS: Tab[] = [
  {
    id: "recent",
    label: "Recent",
    shown: true,
    slice: () => ({ cursor: null, type: null }),
    // Notes written since the repository was first seen; opening Recent clears it.
    badge: ({ notes }) => ((notes?.badge ?? 0) > 0 ? "dot" : null),
  },
  {
    id: "plans",
    label: "Plans",
    shown: true,
    slice: () => ({ cursor: null, folded: [...FOLDED] }),
    // Plans with a parked or blocked step: waiting on the owner. Nothing at zero.
    badge: (cx) =>
      cx.shown && cx.textOf
        ? plansKept(cx as unknown as Parameters<typeof plansKept>[0])?.waiting || null
        : null,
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
      const kept =
        cx.shown && cx.textOf ? fixesKept(cx as unknown as Parameters<typeof fixesKept>[0]) : null;
      return kept ? openCount(kept, hiddenIn(cx.shown?.shelf)) : null;
    },
  },
  { id: "files", label: "Files", shown: true, slice: () => ({ opened: [], cursor: null }) },
];

/** The lists the tab bar draws. */
export const shownTabs = (): Tab[] => TABS.filter((tab) => tab.shown);

/** The list a panel opens on: the first one drawn. */
export const firstTab = (): TabId => shownTabs()[0]?.id ?? "files";

/** A fresh slice for every list, folds closed and nothing selected. */
export const slices = (): TabSlices =>
  Object.fromEntries(TABS.map((tab) => [tab.id, tab.slice()])) as unknown as TabSlices;

/** The tab a panel shows: its own choice while that list is drawn, else the first. */
export const tabOf = (panel: { tab: string }): TabId =>
  shownTabs().find((tab) => tab.id === panel.tab)?.id ?? firstTab();

/** What `tab` shows after its label now. */
export const badgeOf = (tab: Tab, cx: BadgeContext): BadgeValue => tab.badge?.(cx) ?? null;

/**
 * The list the body draws: the tab chosen, or while a search's answer is drawn and the chosen list
 * doesn't draw one, the first list that does.
 * @param panel
 * @param searchState
 * @param answers Whether a list draws a search's answer, by its id.
 * @param order The lists' ids, in the order the registry holds them.
 */
export function listShown(
  panel: { tab: string },
  searchState: string,
  answers: (id: string) => boolean,
  order: readonly string[] = TABS.map((tab) => tab.id),
): string {
  const tab = tabOf(panel);
  if (searchState === "idle" || answers(tab)) return tab;
  return order.find(answers) ?? tab;
}
