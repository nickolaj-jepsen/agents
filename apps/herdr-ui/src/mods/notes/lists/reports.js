// Reports: the notes the catalogue calls reports, newest first, with their titles. A press opens one in the floating reader and
// gives the keyboard back to the terminal; Enter opens one and keeps it in the list.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { readingTime, reportRow, reportsOf, stepReports } from "./reports.pure.js";
import { DETAIL_SIZE, REPORT_LEAD, REPORT_ROW, REPORT_TITLE_SIZE } from "../ui.js";
import { ageText, detailText, rowFrame, scrollArea, titleText } from "./parts.js";

/** The body of the tab while Reports is shown. */
export function draw(view, t, { shown }) {
  if (!shown) return view.hint(t, "Reading this repository's store…");
  if (shown.unsupported) return view.notice(t, shown.unsupported);
  const slice = view.panel.tabs.reports;
  const notes = reportsOf(shown);
  const rows = notes.length
    ? notes.map((note) => ({ id: note.id, el: row(view, t, note, slice.cursor === note.id) }))
    : [view.hint(t, "No reports yet. What an agent writes under reports/ shows up here.")];
  return scrollArea(view, "notes-reports", rows, { pad: { x: 10, top: 6, bottom: 6 } });
}

/** The keys, while the list has them: a step through the reports, and Enter to read one. */
export function key(view, key, cx) {
  const slice = view.panel.tabs.reports;
  const step = stepReports(reportsOf(view.ctl().following().shown), slice.cursor, key);
  if (!step) return false;
  if (step.cursor) {
    slice.cursor = step.cursor;
    view.reveal(step.cursor);
  }
  if (step.open) view.float(step.open, cx, { keys: "list" });
  return true;
}

function row(view, t, note, selected) {
  const { title, lead, topic, time } = reportRow(
    note,
    view.ctl().entry(note),
    undefined,
    view.ctl().derive(note, "reports.time", readingTime),
  );
  return rowFrame(t, {
    id: `notes-report-${note.id}`,
    note,
    selected,
    column: true,
    height: lead ? REPORT_ROW + REPORT_LEAD : REPORT_ROW,
    px: 8,
    press: (_e, cx) => {
      view.panel.tabs.reports.cursor = note.id;
      view.float(note, cx);
      cx.notify();
    },
  })
    .child(titleText(t, title, { size: REPORT_TITLE_SIZE, semibold: true }))
    .when(Boolean(lead), (el) =>
      el.child(
        div()
          .h(REPORT_LEAD)
          .overflow_hidden()
          .whitespace_normal()
          .text_size(DETAIL_SIZE)
          .line_height("17px")
          .text_color(t.muted)
          .child(lead),
      ),
    )
    .child(
      h_flex()
        .gap(6)
        .child(detailText(t, topic).flex_1())
        .when(Boolean(time), (el) => el.child(detailText(t, time)))
        .child(ageText(t, note)),
    );
}
