// The reader's view of a report's source: a note in the research format (`### Takeaway` and `### Gaps`
// under each question) opens as question, takeaway and gaps, then the rest; any other is Markdown. The
// contents panel lists the report and its sources, with the open one marked.
import type { Context, Element } from "gpui-kit";
import type { ReadableTheme } from "../colors.pure.ts";
import type { Controller } from "../controller.ts";
import type { ReaderGroup, ReaderNote } from "../reader-state.ts";
import type { ContentsGroupItem } from "./contents.ts";
import { drawText, type MarkdownView, type Reading } from "./markdown.ts";
import { arrangeSource, contentsGroups, isDigest } from "./source.pure.ts";

export const shown = true;

/** What the reader's header calls this kind of note. */
export const label = "Source";

export const headed = true;

export const arrange = arrangeSource;

export interface SourceGroupsView<N extends ReaderNote = ReaderNote> {
  ctl: () => { entry?: Controller["entry"] };
  navigate?: (note: N, cx: Context) => void;
}

/** The reader's body: one view a section, the takeaway and gaps set off by a bar. */
export function draw(view: MarkdownView, t: ReadableTheme, reading: Reading): Element | Element[] {
  return drawText(view, t, reading, {
    arrange,
    accent: (heading) => (isDigest(heading) ? t.dim : undefined),
  });
}

/** The panel's groups: the way back to the report, and the report's sources with this one marked. */
export function groups<N extends ReaderNote = ReaderNote>(
  view: SourceGroupsView<N>,
  { note, groups: all = [] }: { note: N; groups?: readonly ReaderGroup<N>[] },
): ContentsGroupItem<N>[] {
  return contentsGroups(all, note, (n) => {
    const entry = view.ctl().entry?.(n);
    return entry && !entry.pending ? entry.title : undefined;
  }).map((group) => ({
    ...group,
    rows: group.rows.map((row) => ({
      ...row,
      run: (cx: Context) => {
        if (!row.current) view.navigate?.(row.note, cx);
      },
    })),
  }));
}
