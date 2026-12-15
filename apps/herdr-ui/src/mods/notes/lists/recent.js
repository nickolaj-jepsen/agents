// Recent: every note by date, grouped Since yesterday, Earlier in <month>, then by month, with a
// type filter over them. Rows are drawn by file name and take their titles as the catalogue's reads
// answer. A press opens a note in the floating reader and gives the keyboard back to the terminal;
// Enter opens one and keeps it in the list.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { age } from "@agents/notes/shelf.ts";
import { typeLabel } from "@agents/notes/catalog.ts";
import { chipLines, chipWidth, CHIP_GAP, notesOf, recentOf } from "./recent.pure.js";
import { stepReports } from "./reports.pure.js";
import { CHIP, FILTER_WIDTH, RECENT_ROW, TYPE_ICON } from "../ui.js";

const slice = (view) => view.panel.tabs.recent;

const groupsOf = (view, shown) =>
  recentOf(shown, (note) => view.ctl().entry(note), { type: slice(view).type });

/** The body of the tab while Recent is shown. */
export function draw(view, t, { shown }) {
  if (!shown) return view.hint(t, "Reading this repository's store…");
  if (shown.unsupported) return view.notice(t, shown.unsupported);
  const groups = groupsOf(view, shown);
  const type = slice(view).type;
  const body = groups.length
    ? groups.flatMap((group) => [
        heading(t, group.label, group.rows.length),
        ...group.rows.map((row) => line(view, t, row, slice(view).cursor === row.note.id)),
      ])
    : [
        view.hint(
          t,
          type
            ? `No notes of the type ${typeLabel(type)}.`
            : "No notes yet. What an agent writes to the store shows up here.",
        ),
      ];
  return v_flex()
    .flex_1()
    .min_h(0)
    .child(filters(view, t))
    .child(
      v_flex()
        .id("notes-recent")
        .flex_1()
        .min_h(0)
        .pb(6)
        .px(10)
        .overflow_y_scrollbar()
        .children(body),
    );
}

/** The keys, while the list has them: a step through the notes, and Enter to read one. */
export function key(view, key, cx) {
  const step = stepReports(
    notesOf(groupsOf(view, view.ctl().following().shown)),
    slice(view).cursor,
    key,
  );
  if (!step) return false;
  if (step.cursor) slice(view).cursor = step.cursor;
  if (step.open) view.float(step.open, cx, { keys: "list" });
  return true;
}

/** The type filter: All and every type, in lines that fit the narrowest panel. */
function filters(view, t) {
  const chosen = slice(view).type;
  return v_flex()
    .id("notes-recent-filter")
    .flex_none()
    .px(10)
    .pt(8)
    .gap(CHIP_GAP)
    .children(
      chipLines(FILTER_WIDTH).map((chips, i) =>
        h_flex()
          .id(`notes-recent-filter-${i}`)
          .gap(CHIP_GAP)
          .children(
            chips.map((filter) =>
              div()
                .id(`notes-filter-${filter.type ?? "all"}`)
                .flex_none()
                .h(CHIP)
                .w(chipWidth(filter.label))
                .flex()
                .items_center()
                .justify_center()
                .rounded(6)
                .text_size(12)
                .cursor_pointer()
                .when(filter.type === chosen, (el) => el.bg(t.selected).text_color(t.foreground))
                .when(filter.type !== chosen, (el) => el.text_color(t.muted))
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click((_e, cx) => {
                  slice(view).type = filter.type;
                  slice(view).cursor = null;
                  view.takeKeys();
                  cx.notify();
                })
                .child(filter.label),
            ),
          ),
      ),
    );
}

/** A group's heading: its name, a thin line, and how many notes it holds. */
function heading(t, label, count) {
  return h_flex()
    .flex_none()
    .gap(10)
    .items_center()
    .pt(16)
    .pb(6)
    .px(10)
    .text_size(12)
    .child(div().flex_none().font_semibold().text_color(t.muted).child(label))
    .child(div().flex_1().h(1).bg(t.border))
    .child(div().flex_none().text_color(t.dim).child(String(count)));
}

function line(view, t, { note, entry }, selected) {
  const detail = entry.lead && entry.type === "fix" ? entry.lead : typeLabel(entry.type);
  return h_flex()
    .id(`notes-recent-${note.id}`)
    .flex_none()
    .h(RECENT_ROW)
    .px(10)
    .gap(10)
    .items_center()
    .rounded(8)
    .cursor_pointer()
    .when(selected, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .tooltip(note.path ?? note.name)
    .drag_paths([note.file])
    .on_click((_e, cx) => {
      slice(view).cursor = note.id;
      view.float(note, cx);
      cx.notify();
    })
    .child(svg(TYPE_ICON(entry.type)).size(16).flex_none().text_color(t.muted))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(
          h_flex()
            .gap(10)
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(14)
                .font_medium()
                .text_color(t.foreground)
                .child(entry.title),
            )
            .child(
              div()
                .flex_none()
                .text_size(12)
                .text_color(t.dim)
                .child(age(Date.now() - note.at)),
            ),
        )
        .child(div().truncate().text_size(12).text_color(t.dim).child(detail)),
    );
}
