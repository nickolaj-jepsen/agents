import { div, svg } from "gpui-kit";
import { h_flex, Input } from "gpui-base";

/** Handles Up/Down/Tab navigation in a filter-picker overlay. */
export function handlePickerKey(e, cx, state, rows, complete) {
  if (e.key === "down" && rows.length) state.at = (state.at + 1) % rows.length;
  else if (e.key === "up" && rows.length) state.at = (state.at + rows.length - 1) % rows.length;
  else if (e.key === "tab" && complete) {
    state.input.set_value(complete);
    state.filter = complete;
    state.at = 0;
  } else return;
  cx.stop_propagation();
  cx.notify();
}

/** Shared search input row with optional Tab-completion hint. */
export function pickerInput(t, input, { typed, complete, maxHintWidth = 120 }) {
  return h_flex()
    .h(30)
    .flex_none()
    .px(8)
    .gap(6)
    .items_center()
    .rounded(6)
    .border_1()
    .border_color(t.input)
    .bg(t.background)
    .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
    .child(Input.new(input).flex_1().h_full().text_size(12).text_color(t.foreground))
    .when(typed && Boolean(complete), (el) =>
      el.child(
        h_flex()
          .flex_none()
          .max_w(maxHintWidth)
          .gap(4)
          .items_center()
          .text_size(10.5)
          .text_color(t.dim)
          .child(div().min_w(0).truncate().child(complete))
          .child(div().px(4).rounded(3).border_1().border_color(t.border).child("Tab")),
      ),
    );
}
