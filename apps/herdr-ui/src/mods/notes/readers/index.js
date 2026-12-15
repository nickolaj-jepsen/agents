// The reader's view for each kind of note, one module a kind. A view draws the body under the
// reader's header with `draw(view, t, { note, body, path })`; until it is built (`shown`), the note
// is read as Markdown.
import * as plan from "./plan.js";
import * as report from "./report.js";
import * as ideas from "./ideas.js";
import * as fix from "./fix.js";
import * as source from "./source.js";
import * as markdown from "./markdown.js";

/** By the kind the catalogue gives a note (`note.type`); a kind not here is read as Markdown. */
export const READERS = { plan, report, idea: ideas, finding: ideas, fix, source, note: markdown };

/** The view a note is read in. */
export function readerOf(note) {
  const view = READERS[note?.type];
  return view?.shown ? view : markdown;
}
