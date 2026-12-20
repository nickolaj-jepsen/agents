// The reader, without a frame: a header with the contents button, the kind of note and its actions,
// the contents panel beside the text (or over it where there is no room), and the note's body by its
// kind (`readers/`). The floating window draws it now and the dock will; each passes its own
// actions (Close, later Dock or Float) after the note's own, and defines `view.navigate(note, cx)`
// (another note in the same reader) and `view.jump` needs `view.bodyScroll` (a `ScrollHandle`).
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { describe, fileTitle } from "@agents/notes/catalog.ts";
import { labelOf, readerOf } from "./readers/index.js";
import * as contents from "./readers/contents.js";
import { PANEL_WIDTH, contentsPlace } from "./readers/contents.pure.js";
import { contents as open, toggleContents } from "./reader-state.js";
import { ICON, LABELS_NEED, READER_HEAD, READER_PAD, contentsHint } from "./ui.js";
import { pasteActions } from "./paste.js";
import { noteAsk } from "./paste.pure.js";

const stop = (_e, cx) => cx.stop_propagation();

/**
 * What the header calls the note: the catalogue's title, or while the catalogue has not read it,
 * the heading of the words the reader has, else its file name.
 */
function titleOf(view, { note, body, path }) {
  const entry = view.ctl().entry(note);
  if (!entry.pending && entry.title !== fileTitle(note.path ?? path)) return entry.title;
  if (body && "text" in body)
    return describe(note.path ?? path, body.text, {
      memory: note.type === "memory",
      artifact: note.type === "artifact",
    }).title;
  return entry.title;
}

/**
 * One of the header's buttons: `{ id, label, icon?, tooltip?, disabled?, primary?, run(cx) }`, or an
 * `{ element }`, drawn as it is (the paste button's menu). `primary` is the reader's main action, filled.
 */
function button(t, action) {
  if (action.element) return action.element;
  const primary = action.primary && !action.disabled;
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
      .text_color(primary ? t.background : action.disabled ? t.dim : t.muted)
      .when(primary, (el) => el.bg(t.foreground).font_medium())
      .when(Boolean(action.primary && action.disabled), (el) =>
        // The theme's `border` can be its canvas, which draws no line: `selected` is the faintest that does.
        el.border_1().border_color(t.selected),
      )
      .when(Boolean(action.tooltip), (el) => el.tooltip(action.tooltip))
      .when(!action.disabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => (primary ? s.bg(t.muted) : s.bg(t.hover).text_color(t.foreground)))
          .on_click((_e, cx) => action.run(cx)),
      )
      // A press on a button is the button's: it neither drags a window nor reaches what is under it.
      .on_mouse_down("left", stop)
      .when(Boolean(action.icon), (el) => el.child(svg(action.icon).size(11)))
      .when(Boolean(action.label), (el) => el.child(action.label))
  );
}

/** What opens the note outside the reader: the editor, and for an HTML note the browser too. */
function handActions(view, note) {
  return [
    ...(note.kind === "html"
      ? [
          {
            id: "notes-reader-browser",
            label: "Open in browser",
            icon: ICON("git-compare"),
            run: (cx) => view.hand(note, "browser", cx),
          },
        ]
      : []),
    {
      id: "notes-reader-editor",
      label: "Edit",
      icon: ICON("square-pen"),
      tooltip: "Open in your editor",
      run: (cx) => view.hand(note, "app", cx),
    },
  ];
}

/**
 * The reader's whole content for `reading` (`{ note, body, path }`).
 * @param frame `actions`: the frame's own buttons, after the note's; `still`: presses in the body
 *   are stopped there, so that they don't drag the window; `mode`: "floating" or "docked", which
 *   keeps its own contents state; `width`: the reader's width in px, which decides where the panel lies (a window knows its own;
 *   a dock measures).
 */
export function drawReader(
  view,
  t,
  reading,
  { actions = [], still = false, mode = "floating", width = 1000 } = {},
) {
  const { note, path } = reading;
  const kind = readerOf(note);
  const name = titleOf(view, reading);
  const own = kind.actions?.(view, t, reading) ?? [];
  // The note's reference, worked out for the terminal it goes to on the press, never on a draw.
  // Where title and labels don't both fit, the note's title comes first: Edit, Float and Close
  // are icons with their names as tooltips, and the paste button names the program only.
  const narrow = width < LABELS_NEED;
  const iconOnly = (a) =>
    narrow && a.icon && !a.primary
      ? { ...a, label: "", tooltip: a.tooltip ? `${a.label}: ${a.tooltip}` : a.label }
      : a;
  const paste = pasteActions(view, t, {
    id: "notes-reader-paste",
    short: narrow,
    text: (target) => noteAsk(note.file, { ...reading.where, cwd: target.cwd }),
    tooltip: "Pastes the note's path into the prompt, without pressing Enter",
  });
  const place = contentsPlace(width, open[mode]);
  const close = (cx) => {
    if (place === "over") {
      toggleContents(mode);
      cx.notify();
    }
  };
  const toggle = {
    id: "notes-contents-toggle",
    label: "",
    icon: ICON("panel-left"),
    tooltip: contentsHint(open[mode]),
    run: (cx) => {
      toggleContents(mode);
      cx.notify();
    },
  };
  const drawn = kind.draw(view, t, reading);
  const body = v_flex()
    .id("notes-reading-body")
    .flex_1()
    .min_w(0)
    .min_h(0)
    .px(READER_PAD.x)
    .py(READER_PAD.y)
    .overflow_y_scrollbar()
    .when(Boolean(view.bodyScroll), (el) => el.track_scroll(view.bodyScroll))
    // Herdr 0.1.21: a press that reaches the TextView to select also drags the window, and any
    // press, move or release stopped above it ends the selection. Only the title bar drags.
    .when(still, (el) => el.on_mouse_down("left", stop))
    .children(Array.isArray(drawn) ? drawn : [drawn]);
  return v_flex()
    .id("notes-reading")
    .size_full()
    .bg(t.background)
    .text_color(t.foreground)
    .text_size(13)
    .child(
      h_flex()
        .id("notes-reading-head")
        .flex_none()
        .h(READER_HEAD)
        .px(8)
        .gap(8)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .child(button(t, toggle))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(labelOf(note)))
        .child(
          div().flex_1().min_w(0).truncate().text_size(14).font_medium().tooltip(path).child(name),
        )
        .children(
          [
            paste.main,
            paste.menu,
            ...own,
            ...[...handActions(view, note), ...actions].map(iconOnly),
          ]
            .filter(Boolean)
            .map((a) => button(t, a)),
        ),
    )
    .when(Boolean(view.saying?.said), (el) =>
      el.child(
        div()
          .flex_none()
          .px(12)
          .py(4)
          .text_size(11.5)
          .text_color(view.saying.said.warn ? t.blocked : t.muted)
          .child(view.saying.said.text),
      ),
    )
    .child(
      // A row that stretches its children: h_flex would centre them, and the body would not scroll.
      div()
        .flex()
        .flex_1()
        .min_h(0)
        .relative()
        .when(place === "beside", (el) =>
          el.child(contents.draw(view, t, reading, { kind, pick: close })),
        )
        .child(body)
        // Over the text: on top of the body, which keeps its width, and closed by a pick.
        .when(place === "over", (el) =>
          el.child(
            div()
              .absolute()
              .top(0)
              .left(0)
              .bottom(0)
              .w(PANEL_WIDTH)
              .child(contents.draw(view, t, reading, { kind, pick: close })),
          ),
        ),
    );
}
