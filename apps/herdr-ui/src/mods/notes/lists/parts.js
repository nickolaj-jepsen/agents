// What the lists share: a group's heading, a row's frame, the title and detail text, the age, and
// the scroll area that follows the keyboard's cursor. Plain functions that return elements; a list
// adds its own children to a frame.
import { div } from "gpui-kit";
import { h_flex, Scrollbar, v_flex, v_virtual_list } from "gpui-base";
import { settings } from "herdr";
import { age } from "@agents/notes/shelf.ts";
import {
  AREA_PAD,
  DETAIL_SIZE,
  HEAD_BOTTOM,
  HEAD_GAP,
  HEAD_SIZE,
  HEAD_TOP,
  MARK_SIZE,
  ROW_GAP,
  ROW_PAD,
  ROW_RADIUS,
  TITLE_SIZE,
} from "../ui.js";

/**
 * A group's heading: its name (with a fold mark before it when `fold` is given), a thin line, and
 * its count. `press` makes it a button that folds.
 * @param {{ id?: string, fold?: "open" | "closed", strong?: boolean, press?: (e: unknown, cx: any) => void }} [o] `strong`: a file's name over its items, brighter and larger than a period's
 */
export function groupHead(t, label, count, { id, fold, press, strong = false } = {}) {
  const el = h_flex()
    .flex_none()
    .gap(HEAD_GAP)
    .items_center()
    .pt(HEAD_TOP)
    .pb(HEAD_BOTTOM)
    .px(ROW_PAD)
    .text_size(strong ? TITLE_SIZE : HEAD_SIZE)
    .when(Boolean(id), (e) => e.id(id))
    .when(Boolean(press), (e) => e.cursor_pointer().on_click(press))
    .child(
      div()
        .flex_none()
        .font_semibold()
        .text_color(strong ? t.foreground : t.muted)
        .child(fold ? `${fold === "open" ? "▾" : "▸"} ${label}` : label),
    )
    // The theme's `border` is its canvas colour, which draws no line: `selected` is the faintest that does.
    .child(div().flex_1().h(1).bg(t.selected));
  return count === undefined
    ? el
    : el.child(div().flex_none().text_color(t.dim).child(String(count)));
}

/**
 * A row's frame, to add children to: filled when `selected` (the hover keeps that fill, so a
 * pointer on the cursor's row does not lose it), lighter when hovered, a press, the file a drag
 * carries, and its hover text.
 * @param {{ id: string, note: { file: string, path?: string, name: string }, selected: boolean,
 *   height?: number, column?: boolean, px?: number, press?: (e: unknown, cx: any) => void }} o
 * @param o.press Left out for a row of a `virtualArea`, whose items press through `on_item_click`.
 */
export function rowFrame(t, { id, note, selected, height, column = false, px = ROW_PAD, press }) {
  const el = column ? v_flex().justify_center().gap(2) : h_flex().items_center().gap(ROW_GAP);
  return el
    .id(id)
    .flex_none()
    .when(height !== undefined, (e) => e.h(height))
    .px(px)
    .rounded(ROW_RADIUS)
    .cursor_pointer()
    .when(selected, (e) => e.bg(t.selected))
    .hover((s) => s.bg(selected ? t.selected : t.hover))
    .tooltip(note.path ?? note.name)
    .drag_paths([note.file])
    .when(Boolean(press), (e) => e.on_click(press));
}

/** A row's title: one line, the brightest text. `size` and `weight` for a list that wants more. */
export function titleText(t, text, { size = TITLE_SIZE, semibold = false } = {}) {
  return div()
    .flex_1()
    .min_w(0)
    .truncate()
    .text_size(size)
    .text_color(t.foreground)
    .when(semibold, (e) => e.font_semibold())
    .when(!semibold, (e) => e.font_medium())
    .child(text);
}

/** A detail line under a title: dimmer, one line. */
export const detailText = (t, text) =>
  div().min_w(0).truncate().text_size(DETAIL_SIZE).text_color(t.dim).child(text);

/** A note's age at the right of its row, in the detail style. */
export const ageText = (t, note, now = Date.now()) =>
  div()
    .flex_none()
    .text_size(DETAIL_SIZE)
    .text_color(t.dim)
    .child(age(now - note.at));

/**
 * The scroll area a list sits in. `entries` are elements, or `{ id, el }` for a row the keyboard
 * can reach: `view.rowAt` gets its place, so `view.reveal(id)` scrolls to it. The area's own
 * children are what the handle counts, so a list puts no wrapper between.
 * @param {{ rowAt: Map<string, number>, scroll: unknown }} view
 */
export function scrollArea(view, id, entries, { pad = AREA_PAD } = {}) {
  const children = entries.map((entry, i) => {
    if (entry && typeof entry === "object" && "el" in entry) {
      view.rowAt.set(entry.id, i);
      return entry.el;
    }
    return entry;
  });
  return v_flex()
    .id(id)
    .flex_1()
    .min_h(0)
    .px(pad.x)
    .pt(pad.top)
    .pb(pad.bottom)
    .overflow_y_scrollbar()
    .track_scroll(view.scroll)
    .children(children);
}

/**
 * A long list's scroll area, drawing only the items near the view. `items` are `{ key, size,
 * build(), press?(cx), mark?(cx) }`: `size` is the item's height, and `build` is called only for an item in
 * range, so it makes no `on_click`; the item's `mark` is run for a click on its mark, `press` for any other. `view.rowAt` gets
 * the place of every item with an `id`, and `view.reveal(id)` scrolls to it, to the middle when it is out of view.
 * @param {{ rowAt: Map<string, number>, vscroll: any, revealing: any, rowsHeal: any }} view
 * @param {{ id?: string, key: string, size: number, build: () => unknown, press?: (cx: any) => void, mark?: (cx: any) => void }[]} items
 */
export function virtualArea(view, id, items, { pad = AREA_PAD } = {}) {
  const tops = [];
  let top = 0;
  items.forEach((item, i) => {
    tops.push(top);
    top += item.size;
    if (item.id) view.rowAt.set(item.id, i);
  });
  view.revealing = { handle: view.vscroll, sizes: items.map((item) => item.size), tops };
  const byKey = new Map(items.map((item) => [item.key, item]));
  // A row of a virtual list takes no handlers, only the list's own click, which doesn't say where:
  // the box notes the press, and one left of the row's text is the mark's.
  const markEnd = pad.x + ROW_PAD + MARK_SIZE + ROW_GAP / 2;
  let onMark = false;
  return v_flex()
    .id(`${id}-box`)
    .on_mouse_down("left", (e) => {
      onMark = (e.local_position?.x ?? Infinity) / (settings().zoom || 1) < markEnd;
    })
    .relative()
    .flex_1()
    .min_h(0)
    .px(pad.x)
    .pt(pad.top)
    .pb(pad.bottom)
    .child(
      v_virtual_list(
        id,
        items.length,
        items.map((item) => item.size),
        (i) => items[i].key,
        (range) => {
          // Stopped here, the list is blank and no strip says so: the watch asks for a new draw.
          view.rowsHeal.begin(Date.now());
          const rows = items.slice(range.start, range.end).map((item) => item.build());
          view.rowsHeal.end();
          return rows;
        },
      )
        .track_scroll(view.vscroll)
        .on_item_click((key, cx) => {
          const item = byKey.get(key);
          if (onMark && item?.mark) item.mark(cx);
          else item?.press?.(cx);
        }),
    )
    .child(Scrollbar.vertical(id).absolute().inset_0());
}

/**
 * Scrolls a `virtualArea` to item `index`: nothing when it is in view, else to the middle.
 */
export function revealIn({ handle, sizes, tops }, index) {
  const viewport = handle.viewport_size().height;
  const offset = handle.offset().y;
  const top = tops[index];
  if (top >= offset && top + sizes[index] <= offset + viewport) return;
  // The handle has "top" and "center" only; "top" left a cursor stepping down behind the view.
  handle.scroll_to_item(index, "center");
}

/**
 * A row's selection mark, a small box at the row's left: filled with a tick when `on`. A press on it
 * toggles through `press` and does not reach the row; without `press` it is only drawn.
 * @param {{ id: string, on: boolean, press?: (e: unknown, cx: any) => void }} o
 */
export function selectMark(t, { id, on, press }) {
  return div()
    .id(id)
    .flex_none()
    .size(MARK_SIZE)
    .flex()
    .items_center()
    .justify_center()
    .rounded(3)
    .border_1()
    .border_color(on ? t.foreground : t.dim)
    .when(on, (e) => e.bg(t.foreground))
    .tooltip(on ? "Chosen" : "Choose")
    .when(Boolean(press), (e) =>
      // Inside a `virtualArea` a handler here blanks the list: leave `press` out, give the item `mark`.
      e
        .cursor_pointer()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((ev, cx) => {
          cx.stop_propagation();
          press(ev, cx);
        }),
    )
    .child(on ? div().text_size(11).text_color(t.background).child("✓") : div());
}

/** A bordered text button of a list's bar: `{ id, label, tooltip?, disabled?, run(cx) }`. */
export function barButton(t, a) {
  const off = Boolean(a.disabled);
  return div()
    .id(a.id)
    .flex_none()
    .h(24)
    .px(10)
    .flex()
    .items_center()
    .rounded(6)
    .text_size(12)
    .border_1()
    .border_color(t.border)
    .text_color(off ? t.dim : t.foreground)
    .when(Boolean(a.tooltip), (el) => el.tooltip(a.tooltip))
    .when(!off, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => a.run(cx)),
    )
    .child(a.label);
}

/**
 * What stands in for a list when there is no store to list: a read that is going or failed, a
 * folder on another machine, a folder in no repository, or none followed. Null when there is one.
 */
export function withoutStore(view, t, shown) {
  // One place for all of them, where the empty states of the lists sit.
  const say = (el) => scrollArea(view, "notes-none", [el]);
  if (!shown)
    return say(
      view.hint(
        t,
        view.storeError()
          ? "The store couldn't be read: the reason is above."
          : "Reading this repository's store…",
      ),
    );
  if (shown.unsupported) return say(view.notice(t, shown.unsupported));
  if (shown.place === "outside")
    return say(view.hint(t, "This folder is in no git repository, so it has no store."));
  // A store that failed to set up, is a file or is held has no notes to list, and says why.
  if (shown.place === "none" && shown.notice) return say(view.notice(t, shown.notice));
  if (!shown.cwd && !shown.notice)
    return say(view.hint(t, "Follow a folder in a git repository to see its notes."));
  return null;
}
