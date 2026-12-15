// Files: the store as a folder tree; a note pressed in it opens in the floating reader, like every
// list's. The search's answer is drawn here too, as the tree its matches sit in, and the header's
// Collapse all / Expand all is this list's.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { age } from "@agents/notes/shelf.ts";
import { clean } from "@agents/notes/clean.ts";
import { pathOf } from "../work.js";
import { SECTIONS, rowIdOf } from "../tree.js";
import { groupHead, virtualArea } from "./parts.js";
import { DIR, GAP, GROUP_HEAD, ICON, INDENT, MARK, OWN, ROW, ROW_HIT } from "../ui.js";

/** A search's answer is drawn here, as the tree its matches sit in. */
export const answersSearch = true;
/** The body of the tab while Files is shown, or while a search is drawn. */
export function draw(view, t, { shown, search }) {
  return listView(view, t, shown, search);
}

/**
 * The header's one control, named for what it does now: after a walk down the tree it closes it
 * again, and on the roots it opens everything.
 */
export function action(view, t, { shown }) {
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
function openRow(view, note, cx) {
  const shown = view.ctl().following().shown;
  if (shown) view.panel.tabs.files.cursor = rowIdOf(shown.groups, note);
  view.float(note, cx);
  view.reveal(note.id);
}

/** The tree's keys; true when one was taken. */
export function key(view, key, cx) {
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
    if (entered?.note) view.float(entered.note, cx, { keys: "list" });
    if (entered) {
      view.takeKeys();
      view.reveal(files.cursor);
    }
    return true;
  }
  return false;
}

// ---- drawing: the tree ----

function listView(view, t, snapshot, search) {
  const rows = [];
  const tree = view.ctl().rows(view.panel);
  const hits =
    search.state === "found" ? new Map(search.found.hits.map((hit) => [hit.note.id, hit])) : null;
  if (!snapshot) rows.push(view.hint(t, "Reading this repository's store…"));
  else if (snapshot.unsupported) rows.push(view.notice(t, snapshot.unsupported));
  else if (search.state === "waiting" || search.state === "looking")
    rows.push(looking(view, t, search));
  else if (search.state === "none") rows.push(...nothing(view, t, search));
  else {
    if (snapshot.notice) rows.push(view.notice(t, snapshot.notice));
    if (search.state === "found")
      rows.push(
        h_flex()
          .flex_none()
          .h(26)
          .mt(4)
          .gap(6)
          .items_center()
          .child(
            div()
              .text_size(11.5)
              .font_semibold()
              .text_color(t.muted)
              .child(
                search.found.hits.length === 1 ? "1 match" : `${search.found.hits.length} matches`,
              ),
          ),
      );
    else rows.push(...empty(view, t, snapshot));
    let section = null;
    // Every folder open is 800 rows: only those in view are built, when nothing above them varies.
    if (!rows.length && !(search.state === "found" && search.found.held)) {
      const items = [];
      for (const row of tree) {
        if (row.section !== section) {
          section = row.section;
          const part = SECTIONS.find((candidate) => candidate.id === section);
          const said = section === "memory" ? "Read-only" : undefined;
          items.push({
            key: `section:${section}`,
            size: GROUP_HEAD,
            build: () => groupHead(t, part.label, said).h(GROUP_HEAD),
          });
        }
        items.push({
          id: row.id,
          key: row.id,
          size: sizeOf(row, hits),
          build: () => treeRow(view, t, row, hits, snapshot.groups, true),
          // As a press on the list did before: the keys are the tree's after it.
          press: (cx) => {
            pressRow(view, row, cx);
            view.takeKeys();
          },
        });
      }
      return virtualArea(view, "notes-list", items, { pad: { x: 10, top: 6, bottom: 6 } }).pt(6);
    }
    for (const row of tree) {
      if (row.section !== section) {
        section = row.section;
        const part = SECTIONS.find((candidate) => candidate.id === section);
        rows.push(groupHead(t, part.label, section === "memory" ? "Read-only" : undefined));
      }
      view.rowAt.set(row.id, rows.length);
      rows.push(treeRow(view, t, row, hits, snapshot.groups));
    }
    if (search.state === "found" && search.found.held)
      rows.push(
        view.hint(
          t,
          `Read the text of ${search.found.scanned} notes; any others matched by name only.`,
        ),
      );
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

/** What stands in for rows when the store has none: why, and where notes would be written. */
function empty(view, t, snapshot) {
  const empty = !snapshot.groups.length;
  if (snapshot.place === "outside")
    return [view.hint(t, "This folder is in no git repository, so it has no store.")];
  if (empty && snapshot.place === "store")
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
  // No folder at all (a window with no space yet): nothing to say about a store.
  if (empty && !snapshot.cwd && !snapshot.notice)
    return [view.hint(t, "Follow a folder in a git repository to see its notes.")];
  return [];
}

/** The thin lines down the left of a row inside open folders: one for each folder above it. */
const guides = (t, depth, height) =>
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

/**
 * One row of the tree: a folder with what it holds and a chevron, or a note with its kind and
 * age — and, when a search found it, the line that matched under it. A row's depth sets it in
 * under its folder; nothing repeats the path, which the folders above it already say.
 */
/** A row's height in the tree, its margin with it. */
function sizeOf(row, hits) {
  if (row.node.kind === "dir") return DIR;
  return hits?.get(row.node.note.id)?.snippet ? ROW_HIT : ROW;
}

/** A press on a row: a folder opens or closes, a note opens in the reader. */
function pressRow(view, row, cx) {
  if (row.node.kind !== "dir") return openRow(view, row.node.note, cx);
  // A search's folders are open for its answer: a click there steps into the folder, as
  // Enter does, rather than writing a fold the answer would hide.
  view.ctl().clickFolder(view.panel, row.id);
  view.takeKeys();
  view.reveal(view.panel.tabs.files.cursor);
  cx.notify();
}

/** `virtual`: drawn in a `virtualArea`, whose items are pressed through it (`pressRow`). */
function treeRow(view, t, row, hits, groups, virtual = false) {
  const node = row.node;
  const root = row.depth === 0;
  const cursor = view.panel.tabs.files.cursor === row.id;
  if (node.kind === "dir") {
    return h_flex()
      .id(`notes-${row.id}`)
      .flex_none()
      .h(DIR)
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
          .when(root && node.artefacts > 0, (el) =>
            el.child(
              div().flex_none().text_size(10.5).text_color(t.dim).child(`+${node.artefacts}`),
            ),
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
  const hit = hits?.get(node.note.id);
  const path = pathOf(groups, node.note) ?? node.name;
  return h_flex()
    .id(`notes-${row.id}`)
    .flex_none()
    .h(hit?.snippet ? ROW_HIT : ROW)
    .rounded(6)
    .cursor_pointer()
    .when(cursor, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .tooltip(path)
    .drag_paths([node.note.file])
    .when(!virtual, (el) => el.on_click((_e, cx) => openRow(view, node.note, cx)))
    .children(guides(t, row.depth, hit?.snippet ? ROW_HIT : ROW))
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
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(node.name))
            .child(
              div()
                .flex_none()
                .text_size(11)
                .text_color(t.dim)
                .child(age(Date.now() - node.note.at)),
            ),
        )
        .when(Boolean(hit?.snippet), (el) =>
          el.child(
            div()
              .pl(MARK + GAP)
              .truncate()
              .text_size(10.5)
              .text_color(t.muted)
              .child(hit.snippet),
          ),
        ),
    );
}

function looking(view, t, search) {
  return h_flex()
    .flex_none()
    .py(10)
    .gap(GAP)
    .items_center()
    .child(svg(ICON("spinner")).size(12).text_color(t.muted).spin(900))
    .child(div().text_size(11.5).text_color(t.muted).child(`Searching for “${search.query}”`));
}

/** Nothing in this repository holds the words: say so, and say what the search looked at. */
function nothing(view, t, search) {
  return [
    v_flex()
      .flex_none()
      .py(10)
      .gap(4)
      .child(
        div()
          .text_size(12.5)
          .whitespace_normal()
          .child(`No note matches “${clean(search.query)}”`),
      )
      .child(
        div()
          .text_size(11)
          .text_color(t.dim)
          .whitespace_normal()
          .child("Search looks at the names of these notes and the words in them."),
      ),
    ...(search.held
      ? [view.hint(t, `Read the text of ${search.scanned} notes; any others matched by name only.`)]
      : []),
  ];
}
