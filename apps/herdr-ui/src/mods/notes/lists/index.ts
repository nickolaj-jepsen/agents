// Each tab's list module, by the id `tabs.ts` gives it. A module exports:
//   draw(view, t, { shown, search })           the tab's body
//   key(view, key, cx)                         the list's keys; true when one was taken
// and may export:
//   action(view, t, { shown, search })         the header's control for this list, or null
//   back(view, cx)                             Esc, left or backspace; true when it was taken
//   leave(view)                                called when leaving this tab

// Its pure part, for specs without Herdr, sits beside it in `<id>.pure.ts`.
import type { Context, Element } from "gpui-kit";
import type { ReadableTheme } from "../colors.pure.ts";
import type { TabId } from "../tabs.ts";
import type { ListDrawContext, ListView } from "./parts.ts";
import * as recent from "./recent.ts";
import * as plans from "./plans.ts";
import * as reports from "./reports.ts";
import * as ideas from "./ideas.ts";
import * as fixes from "./fixes.ts";
import * as files from "./files.ts";

export interface ListModule {
  draw(view: ListView, t: ReadableTheme, cx: ListDrawContext): Element;
  key(view: ListView, key: string, cx: Context): boolean;
  action?: (view: ListView, t: ReadableTheme, cx: ListDrawContext) => Element | null;
  back?: (view: ListView, cx?: Context) => boolean;
  leave?: (view: ListView) => void;
  answersSearch?: boolean;
}

export const LISTS: Record<TabId, ListModule> = { recent, plans, reports, ideas, fixes, files };
