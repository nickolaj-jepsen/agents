// Each tab's list module, by the id `tabs.js` gives it. A module exports:
//   draw(view, t, { shown, search })           the tab's body
//   key(view, key, cx)                         the list's keys; true when one was taken
// and may export:
//   action(view, t, { shown, search })         the header's control for this list, or null
//   back(view, cx)                             Esc, left or backspace; true when it was taken
//   answersSearch = true                       a search's answer is drawn by this list
// Its pure part, for specs without Herdr, sits beside it in `<id>.pure.js`.
import * as recent from "./recent.js";
import * as plans from "./plans.js";
import * as reports from "./reports.js";
import * as ideas from "./ideas.js";
import * as fixes from "./fixes.js";
import * as files from "./files.js";

export const LISTS = { recent, plans, reports, ideas, fixes, files };
