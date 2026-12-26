// Files: the store as a folder tree; a note pressed in it opens in the floating reader, like every
// list's. The header's Collapse all / Expand all is this list's.
import { div, svg, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { age } from "@agents/notes/shelf.ts";
import type { ReadableTheme } from "../colors.pure.ts";
import { pathOf, type Group, type Note, type Snapshot } from "../work.ts";
import { SECTIONS, rowIdOf, titleAfter, type SectionId, type TreeRow } from "../tree.ts";
import {
  groupHead,
  virtualArea,
  withoutStore,
  type ListDrawContext,
  type ListView,
  type VirtualItem,
} from "./parts.ts";
import { DIR, GAP, GROUP_HEAD, ICON, INDENT, MARK, OWN, ROW, ROW_PAD } from "../ui.ts";

/** The body of the tab while Files is shown. */
export function draw(view: ListView, t: ReadableTheme, { shown }: ListDrawContext): Element {
  return listView(view, t, shown);
}

/**
 * The header's one control, named for what it does now: after a walk down the tree it closes it
 * again, and on the roots it opens everything.
 */
export function action(
  view: ListView,
  t: ReadableTheme,
  { shown }: ListDrawContext,
): Element | null {
  if (!shown?.groups.length) return null;
  const files = view.panel.tabs.files;
  return h_flex()
    .id("notes-fold-all")
    .h(20)
    .px(6)
    .flex_none()
    .items_center()
    .rounded(4)
    .text_size(10.5)
    .text_color(t.muted)
    .cursor_pointer()
    .tooltip(files.opened.length ? "Close every folder" : "Open every folder in this tree")
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => {
      if (files.opened.length) view.ctl().collapseAll(view.panel);
      else view.ctl().expandAll(view.panel);
      view.takeKeys();
      cx.notify();
    })
    .child(files.opened.length ? "Collapse all" : "Expand all");
}

/** Opens a note in the reader, and puts the keys on its row. */
function openRow(view: ListView, note: Note, cx: Context): void {
  const shown = view.ctl().following().shown;
  if (shown) view.panel.tabs.files.cursor = rowIdOf(shown.groups, note);
  view.float(note, cx);
  view.reveal(note.id);
}

/** The tree's keys; true when one was taken. */
export function key(view: ListView, key: string, cx: Context): boolean {
  const panel = view.panel;
  const files = panel.tabs.files;
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    view.ctl().move(panel, step);
    view.reveal(files.cursor);
    return true;
  }
  // Right opens the folder the keys are on, and then steps into it; left closes it, and then
  // steps out to the folder that holds it.
  if (key === "right" || key === "l") {
    view.ctl().right(panel);
    view.reveal(files.cursor);
    return true;
  }
  if (key === "left" || key === "h") {
    view.ctl().left(panel);
    view.reveal(files.cursor);
    return true;
  }
  if (key === "enter") {
    const entered = view.ctl().enter(panel);
    // A note opens in the reader and the keys stay in the list; a folder opened or closed.
    if (typeof entered === "object" && entered.note) view.float(entered.note, cx, { keys: "list" });
    if (entered) {
      view.takeKeys();
      view.reveal(files.cursor);
    }
    return true;
  }
  return false;
}

// ---- drawing: the tree ----

function listView(view: ListView, t: ReadableTheme, snapshot: Snapshot | null): Element {
  const without = withoutStore(view, t, snapshot);
  if (without || !snapshot) return without ?? view.hint(t, "Reading this repository's store…");
  const rows: Element[] = [];
  const tree = view.ctl().rows(view.panel);
  if (snapshot.notice) rows.push(view.notice(t, snapshot.notice));
  rows.push(...empty(t, snapshot));
  let section: SectionId | null = null;
  // Every folder open is 800 rows: only those in view are built, when nothing above them varies.
  if (!rows.length) {
    const files = view.panel.tabs.files;
    const area = virtualArea(view, "notes-list", itemsOf(view, t, tree, snapshot.groups), {
      pad: { x: 10, top: 6, bottom: 6 },
    }).pt(6);
    if (files.scrollTo) {
      view.reveal(files.scrollTo);
      files.scrollTo = null;
    }
    return area;
  }
  for (const row of tree) {
    if (row.section !== section) {
      section = row.section;
      const part = SECTIONS.find((candidate) => candidate.id === section);
      rows.push(
        groupHead(
          t,
          part?.label ?? section,
          section === "memory" || section === "artifacts" ? "Read-only" : undefined,
        ),
      );
    }
    view.rowAt.set(row.id, rows.length);
    rows.push(treeRow(view, t, row, snapshot.groups));
  }
  return (
    v_flex()
      .id("notes-list")
      .flex_1()
      .min_h(0)
      .py(6)
      .px(10)
      .overflow_y_scrollbar()
      .track_scroll(view.scroll)
      // The keyboard comes after the click that was meant, on the release: what the click opened is
      // opened first, and the keys are the tree's from then on.
      .on_click(() => view.takeKeys())
      .children(rows)
  );
}

interface KeptItems {
  view: ListView;
  t: ReadableTheme;
  items: VirtualItem[];
}

/**
 * The virtual list's items for `tree`'s rows, made once for the rows (which are kept until the
 * snapshot or the folders open change) and not at each draw. What a row reads that varies (the
 * theme, the cursor) is read when it is built, from `kept.t` and the panel.
 */
const itemsKept = new WeakMap<TreeRow<Note>[], KeptItems>();
function itemsOf(
  view: ListView,
  t: ReadableTheme,
  tree: TreeRow<Note>[],
  groups: readonly Group[],
): VirtualItem[] {
  const existing = itemsKept.get(tree);
  if (existing && existing.view === view) {
    existing.t = t;
    return existing.items;
  }
  const kept: KeptItems = { view, t, items: [] };
  itemsKept.set(tree, kept);
  let section: SectionId | null = null;
  for (const row of tree) {
    if (row.section !== section) {
      section = row.section;
      const part = SECTIONS.find((candidate) => candidate.id === section);
      const label = part?.label ?? section;
      const said = section === "memory" || section === "artifacts" ? "Read-only" : undefined;
      kept.items.push({
        key: `section:${section}`,
        size: GROUP_HEAD,
        build: () => groupHead(kept.t, label, said).h(GROUP_HEAD),
      });
    }
    kept.items.push({
      id: row.id,
      key: row.id,
      size: sizeOf(row),
      build: () => treeRow(view, kept.t, row, groups, true),
      // As a press on the list did before: the keys are the tree's after it.
      press: (cx) => {
        pressRow(view, row, cx);
        view.takeKeys();
      },
    });
  }
  return kept.items;
}

/** What stands in for rows when the store has none: why, and where notes would be written. */
function empty(t: ReadableTheme, snapshot: Snapshot): Element[] {
  const isEmpty = !snapshot.groups.length;
  if (isEmpty && snapshot.place === "store")
    return [
      v_flex()
        .flex_none()
        .py(8)
        .gap(3)
        .child(div().text_size(12.5).child("No notes yet"))
        .child(
          div()
            .text_size(11)
            .text_color(t.dim)
            .whitespace_normal()
            .child("What an agent writes under .agents/store shows up here."),
        ),
    ];
  return [];
}

/** The thin lines down the left of a row inside open folders: one for each folder above it. */
const guides = (t: ReadableTheme, depth: number, height: number): Element[] =>
  Array.from({ length: depth }, (_, i) =>
    div()
      .id(`guide-${i}`)
      .flex_none()
      .w(INDENT)
      .h(height)
      .child(
        div()
          .ml(MARK / 2 - 1)
          .w(1)
          .h(height)
          .bg(t.dim),
      ),
  );

/** A row's height in the tree, its margin with it. */
function sizeOf(row: TreeRow<Note>): number {
  return row.node.kind === "dir" ? DIR : ROW;
}

/** A press on a row: a folder opens or closes, a note opens in the reader. */
function pressRow(view: ListView, row: TreeRow<Note>, cx: Context): void {
  if (row.node.kind !== "dir") {
    openRow(view, row.node.note, cx);
    return;
  }
  view.ctl().clickFolder(view.panel, row.id);
  view.takeKeys();
  view.reveal(view.panel.tabs.files.cursor);
  cx.notify();
}

/**
 * One row of the tree: a folder with what it holds and a chevron, or a note with its kind and
 * age. A row's depth sets it in under its folder; nothing repeats the path, which the folders above
 * it already say.
 * `virtual`: drawn in a `virtualArea`, whose items are pressed through it (`pressRow`).
 */
function treeRow(
  view: ListView,
  t: ReadableTheme,
  row: TreeRow<Note>,
  groups: readonly Group[],
  virtual = false,
): Element {
  const node = row.node;
  const root = row.depth === 0;
  const cursor = view.panel.tabs.files.cursor === row.id;
  if (node.kind === "dir") {
    const artefacts = node.artefacts ?? 0;
    return h_flex()
      .id(`notes-${row.id}`)
      .flex_none()
      .h(DIR)
      .pr(ROW_PAD)
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .when(cursor, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .tooltip(`${row.open ? "Close" : "Open"} ${node.id.replace(/^(store:|memory)/, "")}`)
      .when(!virtual, (el) => el.on_click((_e, cx) => pressRow(view, row, cx)))
      .children(guides(t, row.depth, DIR))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .h_full()
          .gap(GAP)
          .items_center()
          .child(
            svg(ICON(row.open ? "chevron-down" : "chevron-right"))
              .size(MARK)
              .flex_none()
              .text_color(t.muted),
          )
          .child(
            div().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(node.name),
          )
          .when(node.notes > 0, (el) =>
            el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(String(node.notes))),
          )
          .when(root && artefacts > 0, (el) =>
            el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(`+${artefacts}`)),
          )
          .child(div().flex_1())
          .when(node.at > 0, (el) =>
            el.child(
              div()
                .flex_none()
                .text_size(11)
                .text_color(t.dim)
                .child(age(Date.now() - node.at)),
            ),
          ),
      );
  }
  const path = pathOf(groups, node.note) ?? node.name;
  // What the catalogue has read of the note, never a read of its own; file name until then.
  const found = view.ctl().entry(node.note);
  const title = found.pending ? null : titleAfter(node.name, found.title);
  return h_flex()
    .id(`notes-${row.id}`)
    .flex_none()
    .h(ROW)
    .pr(ROW_PAD)
    .rounded(6)
    .cursor_pointer()
    .when(cursor, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .tooltip(path)
    .drag_paths([node.note.file])
    .when(!virtual, (el) => el.on_click((_e, cx) => openRow(view, node.note, cx)))
    .children(guides(t, row.depth, ROW))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .h_full()
        .gap(1)
        .justify_center()
        .child(
          h_flex()
            .gap(GAP)
            .items_center()
            .child(
              svg(node.note.kind === "html" ? OWN("html") : OWN("note"))
                .size(MARK)
                .flex_none()
                .text_color(cursor ? t.muted : t.dim),
            )
            .child(
              div()
                .when(!title, (el) => el.flex_1())
                .min_w(0)
                .truncate()
                .text_size(12.5)
                .child(node.name),
            )
            .when(Boolean(title), (el) =>
              title
                ? el.child(
                    div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(title),
                  )
                : el,
            )
            .child(
              div()
                .flex_none()
                .text_size(11)
                .text_color(t.dim)
                .child(age(Date.now() - node.note.at)),
            ),
        ),
    );
}
