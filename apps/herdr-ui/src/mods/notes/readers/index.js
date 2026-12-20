// The reader's view for each kind of note, one module a kind, keyed on the catalogue's `note.type`.
// A module exports `shown`, `label` (what the header calls the note), `draw(view, t, reading)` for
// the body under the header, and may export `actions(view, t, reading)`: the header's buttons, each
// `{ id, label, icon?, tooltip?, disabled?, run(cx) }`, and `groups(view, reading)`: groups the
// contents panel adds, `[{ title, rows: [{ id, label, current?, run(cx) }] }]` (a report's sources),
// and `headed = true` (or a function of `reading`, for a kind that draws some notes in its own way) when its `draw` returns one child per `outlineOf(text).sections`, so that the
// panel lists the headings and can jump to them. `reading` is `{ note, body, path, groups }` (`groups`: the list the note was opened from). Until a
// module is built (`shown`), its note is read as Markdown.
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

/**
 * How the note's sections are arranged (`outlineOf`'s second argument): its kind's, which a kind
 * may choose per note (`arrangeFor`, a plan's PROGRESS.md); undefined for as written.
 */
export function arrangeOf(note) {
  const view = readerOf(note);
  return view.arrangeFor ? view.arrangeFor(note) : view.arrange;
}

/** What the header calls a note: its kind's name, whether or not its view is built. */
export const labelOf = (note) =>
  note?.type === "finding"
    ? "Findings"
    : note?.type === "memory" || note?.type === "artifact"
      ? "Memory, read-only"
      : (READERS[note?.type]?.label ?? markdown.label);
