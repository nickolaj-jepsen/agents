// Each tab's list module, by the id `tabs.js` gives it. A module draws the tab's body with
// `draw(view, t, { shown, search, reading })` and may take the list's keys with `key(view, key)`.
import * as recent from "./recent.js";
import * as plans from "./plans.js";
import * as reports from "./reports.js";
import * as ideas from "./ideas.js";
import * as fixes from "./fixes.js";
import * as files from "./files.js";

export const LISTS = { recent, plans, reports, ideas, fixes, files };
