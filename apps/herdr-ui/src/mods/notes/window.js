// The floating reader: one window over the terminal, opened by a press in any list and replaced by
// the next. It is a copy of this mod of its own (`props().reader`), drawing the note `floating`
// holds; the copy that opened it reads the note, and this one follows it on disk — written again,
// it is read again; gone, the window closes.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { openOverlay } from "herdr";
import { floating } from "./controller.js";
import { pathOf } from "./work.js";
import { readerOf } from "./readers/index.js";
import { ICON } from "./ui.js";

/** The window's name: opening it again replaces the one open, where it was left. */
export const WINDOW = "notes-reader";

/** What a note is called in the header, by the folder it sits in. */
const KINDS = { reports: "Report", plans: "Plan", ideas: "Ideas", findings: "Findings" };

/** Opens `note` in the floating reader; the terminal keeps the keyboard. */
export function openFloating(controller, spawn, note) {
  controller.read(spawn, floating, note);
  floating.overlay = openOverlay({
    mod: "notes",
    kind: "window",
    key: WINDOW,
    width: 0.5,
    height: 0.8,
    props: { reader: true },
  });
}

const stop = (_e, cx) => cx.stop_propagation();

/** The window's whole content: a header to drag it by, and the note's body under it. */
export function drawWindow(view, t, close) {
  const reading = view.ctl().readerIn(floating);
  if (!reading) return v_flex().size_full().bg(t.background);
  const { note, reader, shown } = reading;
  const path = pathOf(shown.groups, note);
  const kind = KINDS[path.split("/")[0]] ?? "Note";
  const name = (path.split("/").pop() ?? path).replace(/\.md$/i, "");
  return v_flex()
    .id("notes-window")
    .size_full()
    .min_h(0)
    .bg(t.background)
    .text_color(t.foreground)
    .text_size(13)
    .child(
      h_flex()
        .id("notes-window-head")
        .flex_none()
        .h(40)
        .px(12)
        .gap(8)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .child(div().flex_none().text_size(12).text_color(t.dim).child(kind))
        .child(
          div().flex_1().min_w(0).truncate().text_size(14).font_medium().tooltip(path).child(name),
        )
        .child(
          h_flex()
            .id("notes-window-close")
            .h(24)
            .px(8)
            .gap(4)
            .flex_none()
            .items_center()
            .rounded(6)
            .text_size(12)
            .text_color(t.muted)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_mouse_down("left", stop)
            .on_click(() => close())
            .child(svg(ICON("x")).size(11))
            .child("Close"),
        ),
    )
    .child(
      // Herdr 0.1.21: a press that reaches the TextView to select also drags the window, and any
      // press, move or release stopped above it ends the selection. Only the title bar drags.
      v_flex()
        .id("notes-window-body")
        .flex_1()
        .min_h(0)
        .px(20)
        .py(12)
        .overflow_y_scrollbar()
        .on_mouse_down("left", stop)
        .child(readerOf(note).draw(view, t, { note, body: reader.body, path })),
    );
}
