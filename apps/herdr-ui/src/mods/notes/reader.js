// The reader, without a frame: a header that names the note and holds its actions, the contents
// panel's place, and the note's body by its kind (`readers/`). The floating window draws it now and
// the dock will; each passes its own actions (Close, later Dock or Float) after the note's own.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { labelOf, readerOf } from "./readers/index.js";
import * as contents from "./readers/contents.js";
import { READER_HEAD, READER_PAD } from "./ui.js";

const stop = (_e, cx) => cx.stop_propagation();

/** One of the header's buttons: `{ id, label, icon?, tooltip?, disabled?, run(cx) }`. */
function button(t, action) {
  return (
    h_flex()
      .id(action.id)
      .h(24)
      .px(8)
      .gap(4)
      .flex_none()
      .items_center()
      .rounded(6)
      .text_size(12)
      .text_color(action.disabled ? t.dim : t.muted)
      .when(Boolean(action.tooltip), (el) => el.tooltip(action.tooltip))
      .when(!action.disabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => action.run(cx)),
      )
      // A press on a button is the button's: it neither drags a window nor reaches what is under it.
      .on_mouse_down("left", stop)
      .when(Boolean(action.icon), (el) => el.child(svg(action.icon).size(11)))
      .child(action.label)
  );
}

/**
 * The reader's whole content for `reading` (`{ note, body, path }`).
 * @param frame `actions`: the frame's own buttons, after the note's; `still`: presses in the body
 *   are stopped there, so that they don't drag the window.
 */
export function drawReader(view, t, reading, { actions = [], still = false } = {}) {
  const { note, path } = reading;
  const kind = readerOf(note);
  const name = (path.split("/").pop() ?? path).replace(/\.md$/i, "");
  const own = kind.actions?.(view, t, reading) ?? [];
  const body = v_flex()
    .id("notes-reading-body")
    .flex_1()
    .min_w(0)
    .min_h(0)
    .px(READER_PAD.x)
    .py(READER_PAD.y)
    .overflow_y_scrollbar()
    // Herdr 0.1.21: a press that reaches the TextView to select also drags the window, and any
    // press, move or release stopped above it ends the selection. Only the title bar drags.
    .when(still, (el) => el.on_mouse_down("left", stop))
    .child(kind.draw(view, t, reading));
  return v_flex()
    .id("notes-reading")
    .size_full()
    .min_h(0)
    .bg(t.background)
    .text_color(t.foreground)
    .text_size(13)
    .child(
      h_flex()
        .id("notes-reading-head")
        .flex_none()
        .h(READER_HEAD)
        .px(12)
        .gap(8)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .child(div().flex_none().text_size(12).text_color(t.dim).child(labelOf(note)))
        .child(
          div().flex_1().min_w(0).truncate().text_size(14).font_medium().tooltip(path).child(name),
        )
        .children([...own, ...actions].map((action) => button(t, action))),
    )
    .child(
      // A row that stretches its children: h_flex would centre them, and the body would not scroll.
      div()
        .flex()
        .flex_1()
        .min_h(0)
        .when(contents.shown, (el) => el.child(contents.draw(view, t, reading)))
        .child(body),
    );
}
