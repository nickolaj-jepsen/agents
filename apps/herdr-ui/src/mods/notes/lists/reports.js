// Reports: the notes the catalogue calls reports, newest first, with their titles. A press opens one in the floating reader and
// gives the keyboard back to the terminal; Enter opens one and keeps it in the list. Only the rows
// in view are built, so each row's size is worked out from its title and summary first (`reportSize`).
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { readingTime, reportRow, reportSize, reportsOf, stepReports } from "./reports.pure.js";
import {
  DETAIL_SIZE,
  REPORT_AFTER,
  REPORT_GAP,
  REPORT_LINE,
  REPORT_META,
  REPORT_PAD,
  REPORT_SUMMARY,
  REPORT_TITLE_SIZE,
} from "../ui.js";
import { ageText, detailText, rowFrame, scrollArea, virtualArea } from "./parts.js";

/** The panel's width a row is sized for before the view knows its own. */
const WIDTH = 368;

/** The rows, with what each says and the size it takes: kept while the store and the width stay. */
const rowsOf = (view, shown) => {
  const width = view.panelWidth ?? WIDTH;
  const ctl = view.ctl();
  return ctl.memo("reports", [`${shown.key}:${width}`, shown], () =>
    reportsOf(shown).map((note) => {
      const row = reportRow(note, ctl.entry(note), undefined, undefined, width);
      return { note, row, size: reportSize(row, width) };
    }),
  );
};

/** The body of the tab while Reports is shown. */
export function draw(view, t, { shown }) {
  if (!shown) return view.hint(t, "Reading this repository's store…");
  if (shown.unsupported) return view.notice(t, shown.unsupported);
  const slice = view.panel.tabs.reports;
  const rows = rowsOf(view, shown);
  if (!rows) return view.hint(t, "Reading this repository's store…");
  if (!rows.length)
    return scrollArea(
      view,
      "notes-reports",
      [view.hint(t, "No reports yet. What an agent writes under reports/ shows up here.")],
      { pad: { x: 10, top: 6, bottom: 6 } },
    );
  // The reading times are worked out here, in the draw, whose budget the catalogue keeps: a row's
  // own renderer runs after it, with none, and a 40 KB report's words were counted there.
  const times = new Map(
    rows.map(({ note }) => [note.id, view.ctl().derive(note, "reports.time", readingTime)]),
  );
  return virtualArea(
    view,
    "notes-reports",
    rows.map(({ note, row, size }) => ({
      id: note.id,
      key: note.id,
      size,
      build: () => line(view, t, note, row, size, times, slice.cursor === note.id),
      press: (cx) => {
        slice.cursor = note.id;
        view.float(note, cx);
        cx.notify();
      },
    })),
    { pad: { x: 10, top: 6, bottom: 6 } },
  );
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

/** A report: its title in up to two lines, its summary in two, then topic, reading time and age. */
function line(view, t, note, row, size, times, selected) {
  const { title, titleLines, lead, topic } = row;
  const time = times.get(note.id);
  return div()
    .h(size)
    .child(
      rowFrame(t, {
        id: `notes-report-${note.id}`,
        note,
        selected,
        column: true,
        height: size - REPORT_AFTER,
        px: 8,
      })
        .gap(REPORT_GAP)
        .py(REPORT_PAD)
        .justify_start()
        .child(
          div()
            .h(titleLines * REPORT_LINE)
            .overflow_hidden()
            .whitespace_normal()
            .text_size(REPORT_TITLE_SIZE)
            .line_height(`${REPORT_LINE}px`)
            .font_semibold()
            .text_color(t.foreground)
            .child(title),
        )
        .when(Boolean(lead), (el) =>
          el.child(
            div()
              .h(REPORT_SUMMARY)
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
            .h(REPORT_META)
            .gap(6)
            .child(detailText(t, topic).flex_1())
            .when(Boolean(time), (el) => el.child(detailText(t, time)))
            .child(ageText(t, note)),
        ),
    );
}
