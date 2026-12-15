// Files: the store as a folder tree, and a note read in place in the panel (until the floating
// reader serves it too). The search's answer is drawn here too, as the tree its matches sit in, and
// the header's Collapse all / Expand all is this list's.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, TextView } from "gpui-base";
import { age } from "@agents/notes/shelf.ts";
import { clean } from "@agents/notes/clean.ts";
import { pathOf } from "../work.js";
import { rowIdOf } from "../tree.js";
import { matchRanges } from "../mark.js";
import { DIR, GAP, ICON, INDENT, MARK, OWN, ROW, ROW_HIT } from "../ui.js";

/** A search's answer is drawn here, as the tree its matches sit in. */
export const answersSearch = true;
/** The panel's own reader is drawn here, in place of the tree. */
export const readsInPlace = true;

/** The body of the tab while Files is shown, or while a search is drawn. */
export function draw(view, t, { shown, search, reading }) {
  return reading
    ? readView(view, t, reading.shown, reading.reader)
    : listView(view, t, shown, search);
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

/** The way back: from a note read in place to the tree. */
export function back(view) {
  if (!view.panel.reader) return false;
  view.panel.reader = null;
  view.panel.said = null;
  return true;
}

/** Reads a note in place, and puts the keys on its row. */
function readRow(view, note, cx) {
  const shown = view.ctl().following().shown;
  if (shown) view.panel.tabs.files.cursor = rowIdOf(shown.groups, note);
  view.read(note, cx);
}

/** The tree's keys; true when one was taken. */
export function key(view, key, cx) {
  const panel = view.panel;
  const files = panel.tabs.files;
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    // Reading is walking too: the next note is read in place, as `/notes` does. A folder row has
    // no words, so a note being read moves on through notes only.
    view.ctl().move(panel, step, Boolean(panel.reader));
    if (panel.reader) view.ctl().enter(view.spawnFor(cx), panel);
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
    if (view.ctl().enter(view.spawnFor(cx), panel)) {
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
    for (const row of tree) {
      view.rowAt.set(row.id, rows.length);
      rows.push(treeRow(view, t, row, hits));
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

/**
 * One row of the tree: a folder with what it holds and a chevron, or a note with its kind and
 * age — and, when a search found it, the line that matched under it. A row's depth sets it in
 * under its folder; nothing repeats the path, which the folders above it already say.
 */
function treeRow(view, t, row, hits) {
  const node = row.node;
  const root = row.depth === 0;
  const cursor = view.panel.tabs.files.cursor === row.id;
  const setIn = row.depth * INDENT;
  if (node.kind === "dir") {
    return h_flex()
      .id(`notes-${row.id}`)
      .flex_none()
      .h(root ? DIR + 2 : DIR)
      .mt(root ? 4 : 0)
      .pl(setIn)
      .gap(GAP)
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .when(cursor, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .tooltip(`${row.open ? "Close" : "Open"} ${node.id.replace(/^(store:|memory)/, "")}`)
      .on_click((_e, cx) => {
        // A search's folders are open for its answer: a click there steps into the folder, as
        // Enter does, rather than writing a fold the answer would hide.
        view.ctl().clickFolder(view.panel, row.id);
        view.takeKeys();
        view.reveal(view.panel.tabs.files.cursor);
        cx.notify();
      })
      .child(
        svg(ICON(row.open ? "chevron-down" : "chevron-right"))
          .size(MARK)
          .flex_none()
          .text_color(root ? t.muted : t.dim),
      )
      .child(
        div()
          .min_w(0)
          .truncate()
          .text_size(root ? 11.5 : 12)
          .when(root, (el) => el.font_semibold())
          .text_color(root ? t.muted : t.foreground)
          .child(node.name),
      )
      .when(root && node.memory, (el) =>
        el.child(div().flex_none().text_size(10.5).text_color(t.dim).child("read-only")),
      )
      .child(div().flex_1())
      .when(node.notes > 0, (el) =>
        el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(String(node.notes))),
      )
      .when(root && node.artefacts > 0, (el) =>
        el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(`+${node.artefacts}`)),
      );
  }
  const hit = hits?.get(node.note.id);
  const path = pathOf(view.ctl().following().shown?.groups ?? [], node.note) ?? node.name;
  return v_flex()
    .id(`notes-${row.id}`)
    .flex_none()
    .h(hit?.snippet ? ROW_HIT : ROW)
    .gap(1)
    .justify_center()
    .rounded(6)
    .cursor_pointer()
    .when(cursor, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .tooltip(path)
    .drag_paths([node.note.file])
    .on_click((_e, cx) => readRow(view, node.note, cx))
    .child(
      h_flex()
        .pl(setIn)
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
          .pl(setIn + MARK + GAP)
          .truncate()
          .text_size(10.5)
          .text_color(t.muted)
          .child(hit.snippet),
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

// ---- drawing: the reader ----

function readView(view, t, snapshot, reader) {
  const { note, body } = reader;
  const path = snapshot ? pathOf(snapshot.groups, note) : note.name;
  const base = path.split("/").pop() || path;
  const action = (id, icon, label, onClick) =>
    h_flex()
      .id(id)
      .h(24)
      .px(9)
      .flex_none()
      .gap(5)
      .items_center()
      .rounded(6)
      .bg(t.background)
      .text_size(11.5)
      .text_color(t.foreground)
      .cursor_pointer()
      .hover((s) => s.bg(t.selected))
      .on_click(onClick)
      .child(svg(icon).size(12).text_color(t.muted))
      .child(label);
  return v_flex()
    .id("notes-reader")
    .flex_1()
    .min_h(0)
    .gap(6)
    .px(10)
    .pt(8)
    .on_click(() => view.takeKeys())
    .child(
      h_flex()
        .flex_none()
        .h(24)
        .gap(GAP)
        .items_center()
        .child(
          h_flex()
            .id("notes-back")
            .h(24)
            .px(6)
            .flex_none()
            .gap(4)
            .items_center()
            .rounded(6)
            .text_size(11.5)
            .text_color(t.muted)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => {
              view.panel.reader = null;
              view.panel.said = null;
              view.handle.focus();
              cx.notify();
            })
            .child(svg(ICON("chevron-left")).size(11))
            .child("Back"),
        )
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().child(base))
        .child(
          div()
            .flex_none()
            .text_size(11)
            .text_color(t.dim)
            .child(age(Date.now() - note.at)),
        ),
    )
    .child(
      div()
        .pl(6 + 11 + 4)
        .truncate()
        .text_size(10.5)
        .text_color(t.dim)
        .tooltip(path)
        .child(path),
    )
    .child(
      h_flex()
        .flex_none()
        .h(24)
        .mt(2)
        .gap(6)
        .items_center()
        .when(note.kind === "html", (el) =>
          el.child(
            action("notes-browser", ICON("git-compare"), "Open in browser", (_e, cx) =>
              view.hand(note, "browser", cx),
            ),
          ),
        )
        .child(
          action("notes-editor", ICON("square-pen"), "Open in editor", (_e, cx) =>
            view.hand(note, "app", cx),
          ),
        ),
    )
    .child(div().flex_none().h(1).w_full().bg(t.border))
    .child(
      v_flex()
        .id("notes-body")
        .flex_1()
        .min_h(0)
        .gap(4)
        .py(4)
        .relative()
        .overflow_y_scrollbar()
        .track_scroll(view.bodyScroll)
        .children(bodyRows(view, t, note, body)),
    );
}

function bodyRows(view, t, note, body) {
  if (note.kind === "html")
    return [
      view.hint(t, "An HTML note is opened in the browser or your editor, not read in here."),
    ];
  if (!body) return [view.hint(t, "Reading…")];
  if ("problem" in body) return [view.notice(t, body.problem, true)];
  if (!body.text.trim()) return [view.hint(t, "This note is empty.")];
  // The search's words are painted where they sit, and the first is brought into view once per
  // note and query: Herdr scrolls only to a child, so a see-through one stands where it is.
  const ranges = matchRanges(body.text, view.panel.query);
  const text = TextView.markdown("notes-md", body.text)
    .id("notes-md")
    .selectable(true)
    .text_size(12)
    .text_color(t.foreground);
  for (const { start, end } of ranges) text.highlight_range(start, end, t.selection);
  const rows = [
    // A line of text is read at a comfortable measure, however wide the panel is.
    div().max_w(720).child(text),
  ];
  const key = ranges.length ? `${note.id}\n${view.panel.query.trim()}` : null;
  if (key !== view.scrolledTo) {
    const total = view.bodyScroll.content_size().height;
    const span = view.bodyScroll.viewport_size().height;
    if (!key) view.scrolledTo = null;
    else if (total > 0 && span > 0) {
      // Where the first match sits is guessed from how far into the text it is; a marker a screen
      // tall, centred on the guess, is what is revealed, so the guess may be a screen out.
      const guess = (ranges[0].start / body.text.length) * total;
      rows.push(
        div()
          .absolute()
          .top(Math.max(0, guess - span / 2))
          .h(span)
          .w(1),
      );
      view.bodyScroll.scroll_to_item(rows.length - 1);
      view.scrolledTo = key;
      view.tries = 0;
    } else if (view.tries++ < 20) {
      // The first frame of a note has no size yet: look again once it has one.
      view.cx.spawn(async (cx) => {
        await cx.sleep(100);
        cx.notify();
      });
    }
  }
  return rows;
}
