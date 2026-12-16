// The reader's contents panel, beside the body (or over it where there is no room): the notes that
// belong with the open one, any group a kind of note adds (`groups` of its module: a report's
// sources), and the open note's headings. A heading is brought to the top of the view by
// `jump`. Whether it is open is the reader's state per mode (`reader-state.js`).
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { nearby, sectionIndex, siblingsOf } from "./contents.pure.js";
import { outlineOf } from "./outline.pure.js";
import { LISTED_HEADINGS, PANEL_WIDTH } from "./contents.pure.js";

export const shown = true;

const stop = (_e, cx) => cx.stop_propagation();

export { outlineOf };

/**
 * Brings the section of heading `id` to the top of the body's view. Herdr scrolls a child into view
 * by the least movement, so the body is first sent to its end: coming back up from there, the
 * least movement puts the section's top at the view's top. It takes two frames.
 */
export function jump(view, text, id, cx, arrange) {
  const { sections } = outlineOf(text, arrange);
  scrollToSection(view, sections.length, sectionIndex(sections, id), cx);
}

/** `jump` by index: also how a note's place is taken back when the reader moves (dock.js). */
export function scrollToSection(view, count, at, cx) {
  if (at < 0 || at >= count || !view.bodyScroll) return;
  view.bodyScroll.scroll_to_item(count - 1);
  cx.notify();
  cx.spawn(async (cx) => {
    await cx.sleep(60);
    view.bodyScroll.scroll_to_item(at);
    cx.notify();
  });
}

function entry(t, { id, label, current = false, indent = 0, run }) {
  return div()
    .id(id)
    .flex_none()
    .h(28)
    .pl(8 + indent * 12)
    .pr(8)
    .flex()
    .items_center()
    .rounded(6)
    .text_size(13)
    .text_color(current ? t.foreground : t.muted)
    .when(current, (el) => el.bg(t.selected).font_medium())
    .cursor_pointer()
    .hover((s) => s.bg(current ? t.selected : t.hover).text_color(t.foreground))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => run(cx))
    .child(div().min_w(0).truncate().child(label));
}

const heading = (t, text) =>
  div()
    .flex_none()
    .h(24)
    .mt(6)
    .px(8)
    .flex()
    .items_center()
    .text_size(11.5)
    .font_semibold()
    .text_color(t.dim)
    .child(text);

/**
 * The panel for the note `reading` holds (`{ note, body, path, groups }`: `groups` the store's list).
 * @param over Lies over the text (the caller wraps it, absolutely placed): a pick closes it.
 * @param pick What a press on a heading or a note does besides its own work (closes an `over` panel).
 */
export function draw(view, t, reading, { kind, pick = () => {} }) {
  const { note, body } = reading;
  const rows = [];
  const extra = kind.groups?.(view, reading) ?? [];
  // A source's folder is its report's sources, which the kind lists with the way back.
  const listed = new Set(extra.flatMap((group) => group.rows.map((row) => row.note?.id)));
  const siblings = siblingsOf(reading.groups ?? [], note);
  if (siblings.length > 1 && !siblings.every((s) => listed.has(s.note.id))) {
    rows.push(heading(t, "In this folder"));
    const { rows: listed, more } = nearby(siblings);
    for (const s of listed)
      rows.push(
        entry(t, {
          id: `notes-contents-note-${s.note.id}`,
          label: s.label,
          current: s.current,
          run: (cx) => {
            if (!s.current) view.navigate?.(s.note, cx);
            pick(cx);
          },
        }),
      );
    if (more)
      rows.push(
        entry(t, {
          id: "notes-contents-more",
          label: `${more} more in Files`,
          run: (cx) => {
            view.showInFiles?.(note);
            pick(cx);
          },
        }),
      );
  }
  for (const group of extra) {
    rows.push(heading(t, group.title));
    for (const row of group.rows)
      rows.push(
        entry(t, {
          id: row.id,
          label: row.label,
          current: row.current,
          run: (cx) => {
            row.run(cx);
            pick(cx);
          },
        }),
      );
  }
  const text = body && "text" in body ? body.text : "";
  const headed = typeof kind.headed === "function" ? kind.headed(reading) : kind.headed;
  const arrange = kind.arrangeFor ? kind.arrangeFor(note) : kind.arrange;
  const headings = headed && text ? outlineOf(text, arrange).headings : [];
  if (headings.length) {
    rows.push(heading(t, "On this page"));
    const top = headings.reduce((low, h) => Math.min(low, h.level), 6);
    // A page of thousands of headings lists the first of them: every entry is an element drawn.
    for (const h of headings.slice(0, LISTED_HEADINGS))
      rows.push(
        entry(t, {
          id: `notes-contents-h-${h.id}`,
          label: h.text || "(untitled)",
          indent: h.level - top,
          run: (cx) => {
            jump(view, text, h.id, cx, arrange);
            pick(cx);
          },
        }),
      );
  }
  if (headings.length > LISTED_HEADINGS)
    rows.push(
      div()
        .px(8)
        .py(4)
        .text_size(12)
        .text_color(t.dim)
        .child(`${headings.length - LISTED_HEADINGS} more headings are not listed.`),
    );
  if (!rows.length)
    rows.push(div().px(8).py(8).text_size(12).text_color(t.dim).child("Nothing to list."));
  return v_flex()
    .id("notes-contents")
    .flex_none()
    .w(PANEL_WIDTH)
    .h_full()
    .min_h(0)
    .p(8)
    .gap(1)
    .overflow_y_scrollbar()
    .bg(t.background)
    .border_r(1)
    .border_color(t.border)
    .on_mouse_down("left", stop)
    .children(rows);
}
