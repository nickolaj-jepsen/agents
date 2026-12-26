// The reader's contents panel, beside the body (or over it where there is no room): the notes that
// belong with the open one, any group a kind of note adds (`groups` of its module: a report's
// sources), and the open note's headings. A heading is brought to the top of the view by
// `jump`. Whether it is open is the reader's state per mode (`reader-state.ts`).
import { div, type Context, type Element, type MouseButtonEvent } from "gpui-kit";
import { v_flex, type ScrollHandle } from "gpui-base";
import type { ReadableTheme } from "../colors.pure.ts";
import type { ReaderGroup, ReaderNote } from "../reader-state.ts";
import type { Body } from "../work.ts";
import {
  LISTED_HEADINGS,
  PANEL_WIDTH,
  nearby,
  sectionIndex,
  siblingsOf,
  type ContentsNote,
} from "./contents.pure.ts";
import { outlineOf, type Arrange } from "./outline.pure.ts";

export const shown = true;

export interface ScrollView {
  bodyScroll?: Pick<ScrollHandle, "scroll_to_item"> | null;
}

export interface ContentsBaseView extends ScrollView {
  navigate?: (note: ReaderNote, cx: Context) => void;
  showInFiles?: (note: ReaderNote) => void;
}

export interface ContentsReading<N extends ReaderNote = ReaderNote> {
  note: N;
  body?: Body;
  path?: string;
  groups?: readonly ReaderGroup<N>[];
}

export interface ContentsRowItem<N extends ContentsNote = ContentsNote> {
  id: string;
  label: string;
  current?: boolean;
  note?: N;
  run: (cx: Context) => void;
}

export interface ContentsGroupItem<N extends ContentsNote = ContentsNote> {
  title: string;
  rows: ContentsRowItem<N>[];
}

export interface ContentsKind<
  V extends ContentsBaseView = ContentsBaseView,
  R extends ContentsReading = ContentsReading,
> {
  headed?: boolean | ((reading: R) => boolean);
  arrange?: Arrange;
  arrangeFor?: (note: R["note"]) => Arrange | undefined;
  groups?: (view: V, reading: R) => ContentsGroupItem<ReaderNote>[];
}

interface EntryOptions {
  id: string;
  label: string;
  current?: boolean;
  indent?: number;
  run: (cx: Context) => void;
}

const stop = (_e: MouseButtonEvent, cx: Context): void => cx.stop_propagation();

export { outlineOf };

/**
 * Brings the section of heading `id` to the top of the body's view. Herdr scrolls a child into view
 * by the least movement, so the body is first sent to its end: coming back up from there, the
 * least movement puts the section's top at the view's top. It takes two frames.
 */
export function jump(
  view: ScrollView,
  text: string,
  id: string | null,
  cx: Context,
  arrange?: Arrange,
): void {
  const { sections } = outlineOf(text, arrange);
  scrollToSection(view, sections.length, sectionIndex(sections, id), cx);
}

/** `jump` by index: also how a note's place is taken back when the reader moves (dock.ts). */
export function scrollToSection(view: ScrollView, count: number, at: number, cx: Context): void {
  if (at < 0 || at >= count || !view.bodyScroll) return;
  view.bodyScroll.scroll_to_item(count - 1);
  cx.notify();
  cx.spawn(async (asyncCx) => {
    await asyncCx.sleep(60);
    view.bodyScroll?.scroll_to_item(at);
    asyncCx.notify();
  });
}

function entry(
  t: ReadableTheme,
  { id, label, current = false, indent = 0, run }: EntryOptions,
): Element {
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

const heading = (t: ReadableTheme, text: string): Element =>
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
 * `pick`: what a press on a heading or a note does besides its own work (closes an `over` panel).
 */
export function draw<V extends ContentsBaseView, R extends ContentsReading>(
  view: V,
  t: ReadableTheme,
  reading: R,
  { kind, pick = () => {} }: { kind: ContentsKind<V, R>; pick?: (cx: Context) => void },
): Element {
  const { note, body } = reading;
  const rows: Element[] = [];
  const extra = kind.groups?.(view, reading) ?? [];
  // A source's folder is its report's sources, which the kind lists with the way back.
  const listed = new Set(extra.flatMap((group) => group.rows.map((row) => row.note?.id)));
  const siblings = siblingsOf(reading.groups ?? [], note);
  if (siblings.length > 1 && !siblings.every((s) => listed.has(s.note.id))) {
    rows.push(heading(t, "In this folder"));
    const { rows: nearRows, more } = nearby(siblings);
    for (const s of nearRows)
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
