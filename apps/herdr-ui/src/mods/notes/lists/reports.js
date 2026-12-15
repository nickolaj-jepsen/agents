// Reports: the notes under `reports/`, newest first. A press opens one in the floating reader and
// gives the keyboard back to the terminal; Enter opens one and keeps it in the list.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { age } from "@agents/notes/shelf.ts";
import { reportsOf, stepReports } from "./reports.pure.js";
import { REPORT_ROW } from "../ui.js";

const title = (note) => (note.name.split("/").pop() ?? note.name).replace(/\.md$/i, "");

/** The body of the tab while Reports is shown. */
export function draw(view, t, { shown }) {
  if (!shown) return view.hint(t, "Reading this repository's store…");
  if (shown.unsupported) return view.notice(t, shown.unsupported);
  const slice = view.panel.tabs.reports;
  const notes = reportsOf(shown);
  const rows = notes.length
    ? notes.map((note) => row(view, t, note, slice.cursor === note.id))
    : [view.hint(t, "No reports yet. What an agent writes under reports/ shows up here.")];
  return v_flex()
    .id("notes-reports")
    .flex_1()
    .min_h(0)
    .py(6)
    .px(10)
    .overflow_y_scrollbar()
    .children(rows);
}

/** The keys, while the list has them: a step through the reports, and Enter to read one. */
export function key(view, key, cx) {
  const slice = view.panel.tabs.reports;
  const step = stepReports(reportsOf(view.ctl().following().shown), slice.cursor, key);
  if (!step) return false;
  if (step.cursor) slice.cursor = step.cursor;
  if (step.open) view.float(step.open, cx, { keys: "list" });
  return true;
}

function row(view, t, note, selected) {
  return v_flex()
    .id(`notes-report-${note.id}`)
    .flex_none()
    .h(REPORT_ROW)
    .px(8)
    .gap(2)
    .justify_center()
    .rounded(6)
    .cursor_pointer()
    .when(selected, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .tooltip(`reports/${note.name}`)
    .drag_paths([note.file])
    .on_click((_e, cx) => {
      view.panel.tabs.reports.cursor = note.id;
      view.float(note, cx);
      cx.notify();
    })
    .child(div().truncate().text_size(14).font_medium().text_color(t.foreground).child(title(note)))
    .child(
      h_flex()
        .gap(6)
        .text_size(12)
        .text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child("Report"))
        .child(
          div()
            .flex_none()
            .child(age(Date.now() - note.at)),
        ),
    );
}
