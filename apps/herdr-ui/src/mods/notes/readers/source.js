// The reader's view of a report's source: a note in the research format (`### Takeaway` and `### Gaps`
// under each question) opens as question, takeaway and gaps, then the rest; any other is Markdown. The
// contents panel lists the report and its sources, with the open one marked.
import { arrangeSource, contentsGroups, isDigest } from "./source.pure.js";
import { drawText } from "./markdown.js";

export const shown = true;

/** What the reader's header calls this kind of note. */
export const label = "Source";

export const headed = true;

export const arrange = arrangeSource;

/** The reader's body: one view a section, the takeaway and gaps set off by a bar. */
export function draw(view, t, reading) {
  return drawText(view, t, reading, {
    arrange,
    accent: (heading) => (isDigest(heading) ? t.dim : undefined),
  });
}

/** The panel's groups: the way back to the report, and the report's sources with this one marked. */
export function groups(view, { note, groups: all = [] }) {
  return contentsGroups(all, note, (n) => {
    const entry = view.ctl().entry?.(n);
    return entry && !entry.pending ? entry.title : undefined;
  }).map((group) => ({
    ...group,
    rows: group.rows.map((row) => ({
      ...row,
      run: (cx) => {
        if (!row.current) view.navigate?.(row.note, cx);
      },
    })),
  }));
}
