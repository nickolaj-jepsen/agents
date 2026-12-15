// Fixes: the open doc suggestions, by doc. Rows are drawn by file name until the catalogue has read
// them, and a fix not known to be open is not counted. A press opens one in the floating reader and
// gives the keyboard back to the terminal; Enter opens one and keeps it in the list. The list reads
// nothing itself: `view.ctl().textOf` is the catalogue's cache.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings } from "herdr";
import { age } from "@agents/notes/shelf.ts";
import { fixesOf, stepFixes } from "./fixes.pure.js";
import { CLAIM_LINES } from "../ui.js";

const slice = (view) => view.panel.tabs.fixes;

const rowsOf = (view, shown) => fixesOf(shown, (note) => view.ctl().textOf(note)).rows;

/** The body of the tab while Fixes is shown. */
export function draw(view, t, { shown }) {
  if (!shown) return view.hint(t, "Reading this repository's store…");
  if (shown.unsupported) return view.notice(t, shown.unsupported);
  const rows = rowsOf(view, shown);
  return v_flex()
    .id("notes-fixes")
    .flex_1()
    .min_h(0)
    .py(6)
    .px(10)
    .overflow_y_scrollbar()
    .children(
      rows.length
        ? rows.map((row) => line(view, t, row, slice(view).cursor === row.id))
        : [view.hint(t, "No open doc fixes. An agent files one when a doc is wrong or silent.")],
    );
}

/** The keys, while the list has them: a step through the fixes, and Enter to read one. */
export function key(view, key, cx) {
  const step = stepFixes(rowsOf(view, view.ctl().following().shown), slice(view).cursor, key);
  if (!step) return false;
  if (step.cursor) slice(view).cursor = step.cursor;
  if (step.open) view.float(step.open, cx, { keys: "list" });
  return true;
}

/** What a row says under its claim: who found it and when, or what is known of a fix not read. */
function detailOf(row) {
  if (row.state === "unread") return "Reading…";
  if (row.state === "unknown")
    return ["Not read as a doc fix", row.status && `status ${row.status}`]
      .filter(Boolean)
      .join(" · ");
  return [row.by && `Found by ${row.by}`, row.repeats].filter(Boolean).join(" · ");
}

function line(view, t, row, selected) {
  const note = row.note;
  return v_flex()
    .id(`notes-fix-${row.id}`)
    .flex_none()
    .py(8)
    .px(8)
    .gap(2)
    .rounded(6)
    .cursor_pointer()
    .when(selected, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .tooltip(note.path ?? note.name)
    .drag_paths([note.file])
    .on_click((_e, cx) => {
      slice(view).cursor = row.id;
      view.float(note, cx);
      cx.notify();
    })
    .child(
      h_flex()
        .gap(10)
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(13)
            .font_family(settings().font_family ?? "JetBrains Mono")
            .font_medium()
            .text_color(t.foreground)
            .child(row.title),
        )
        .when(Boolean(row.kind), (el) =>
          el.child(div().flex_none().text_size(12).text_color(t.muted).child(row.kind)),
        )
        .child(
          div()
            .flex_none()
            .text_size(12)
            .text_color(t.dim)
            .child(age(Date.now() - note.at)),
        ),
    )
    .when(Boolean(row.claim), (el) =>
      el.child(
        div()
          .max_h(CLAIM_LINES * 17)
          .overflow_hidden()
          .whitespace_normal()
          .text_size(12)
          .line_height("17px")
          .text_color(t.muted)
          .child(row.claim),
      ),
    )
    .child(div().truncate().text_size(12).text_color(t.dim).child(detailOf(row)));
}
