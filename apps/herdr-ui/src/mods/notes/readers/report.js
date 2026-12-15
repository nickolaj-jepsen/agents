// The reader's view of a report: Markdown, with its sources in the contents panel.
import * as markdown from "./markdown.js";
import { groups as contentsGroups } from "./source.js";

export const shown = true;

/** What the reader's header calls this kind of note. */
export const label = "Report";

export const headed = true;

/** The reader's body for this kind of note. */
export const draw = markdown.draw;

/** The report's sources, when it has any: a report with none has no such group. */
export const groups = contentsGroups;
