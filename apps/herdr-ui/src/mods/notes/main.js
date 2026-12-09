// The Notes tab: the shown repository's store beside the work queue — a heading that says which
// repository it is and how much is in it, its folders with what each holds, the notes under them,
// a search over names and text, and a note read in place. One copy (the layout's 0px `feed` block)
// follows the shown space, links the store and publishes how many notes were written since the
// repository was first seen; every copy reads the same module-level state. What the tab does is in
// `controller.js`, how a list is presented is in `present.js`, and this file draws it.
import { View, div, svg } from "gpui-kit";
import { ScrollHandle, h_flex, v_flex, Input, InputState, TextView } from "gpui-base";
import {
  theme,
  props,
  spaces,
  panes,
  focused,
  shared,
  setShared,
  home,
  layout,
  watchFolder,
  checking,
} from "herdr";
import { age } from "@agents/notes/shelf.ts";
import { clean } from "@agents/notes/clean.ts";
import { createNotes, followKey, followOf, pathOf } from "./work.js";
import { createController, createPanel, store } from "./controller.js";
import { matchRanges } from "./mark.js";
import { headingOf, searchState } from "./present.js";
import { herdrHost, shellEnv } from "./host.js";

/** The app's own marks: chevrons, the spinner and the search lens are drawn from here. */
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
/** This tab's own: a note, and an HTML note. */
const OWN = (name) => `mods/notes/${name}.svg`;
/** How often a copy looks: a space switch, a clear, or a search to ask again is noticed within a second. */
const TICK = 1000;
/** The wait before a search runs while the query is still being typed. */
const TYPING = 160;
/** A row's mark, the gap after it, and how far a folder's children are set in under it. */
const MARK = 12;
const GAP = 6;
const INDENT = 12;
/** Rows: a folder, a note, and a note with the matched line under it. */
const DIR = 24;
const ROW = 26;
const ROW_HIT = 40;

let notes;
/** The Notes tab's steps, made once the first copy runs: they ask the host for the home folder. */
const state = () =>
  (notes ??= createNotes({
    host: herdrHost(),
    home: home(),
    env: shellEnv,
    clock: () => Date.now(),
  }));

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

/** Whether the panel is open with this tab shown: what counts as the person opening Notes. */
function openTab() {
  const root = layout();
  const panel = find(root, "panel");
  const body = find(root, "panel-body");
  return Boolean(panel && !panel.hidden && body?.active === "notes");
}

/** The folder the shown space stands in, and the machine it is on. */
const followed = () => followOf({ spaces: spaces(), panes: panes(), focused: focused() });

/** The tab's steps, over the state this copy of the mod was given. */
const controller = () =>
  createController({
    notes: state,
    followed,
    openTab,
    share: setShared,
    clock: () => Date.now(),
  });

export default class Notes extends View {
  init(_props, cx) {
    this.feed = Boolean(props()?.feed);
    if (!this.feed) {
      this.panel = createPanel();
      this.handle = cx.focus_handle();
      this.scroll = ScrollHandle.new();
      this.bodyScroll = ScrollHandle.new(); // the open note's
      this.cx = cx;
      this.tries = 0;
      this.scrolledTo = null; // the note and query the reader was last brought to the first match for
      this.typing = false;
      this.rowAt = new Map(); // a note's row in what the list drew, for the keyboard to find it
      this.input = InputState.new({ placeholder: "Search notes" });
      this.input.on("change", (_e, cx) => {
        this.panel.query = this.input.value();
        this.panel.said = null;
        // The search runs when the typing stops; one that was already answered is not run again.
        cx.spawn(async (cx) => {
          await cx.sleep(TYPING);
          this.revalidate(cx);
        });
      });
      this.input.on("submit", (_e, cx) => this.find(cx));
      this.input.on("focus", (_e, cx) => {
        this.typing = true;
        cx.notify();
      });
      this.input.on("blur", (_e, cx) => {
        this.typing = false;
        cx.notify();
      });
      // Opening the tab reads what is there: the link is asked about now, and the count starts
      // again from here.
      if (checking()) return; // `herdr-app check` runs init() for real: start nothing
      const follow = followed();
      state().opened(follow);
      controller().publish(followKey(follow));
      this.load(cx, true);
      // The list and the note being read can change under the tab while it is open; the answers it
      // was given belong to one revision of the store, and are asked for again when it moves.
      cx.timer.every(TICK, (cx) => this.revalidate(cx));
      return;
    }
    if (checking()) return; // `herdr-app check` runs init() for real: start nothing
    if (store.feeding) return;
    store.feeding = true;
    // A restart counts from nothing: the header may hold the last session's count until the first
    // load answers, and a new session's count is never that.
    setShared("notes", { key: null, badge: 0, newest: null, rev: "" });
    cx.timer.every(TICK, (cx) => this.tick(cx));
    this.tick(cx);
  }

  /** Runs a task on this copy, and redraws it when the task is done, whatever it did. */
  spawnFor(cx) {
    return (work) =>
      cx.spawn(async (cx) => {
        try {
          await work();
        } finally {
          cx.notify();
        }
      });
  }

  render() {
    if (this.feed) return div();
    const t = theme();
    shared("notes"); // redraw with the feed
    // The list drawn is the one read for the folder followed now: anything else is asking again.
    const shown = controller().following().shown;
    // The reader is drawn only for the repository it was opened in, and for a note still in this
    // one; `readerIn` says which, so the note's path alone never stands for another repository's.
    const reading = controller().readerIn(this.panel);
    const search = searchState(this.panel, shown);
    this.rowAt = new Map();
    const body = reading
      ? this.readView(t, reading.shown, reading.reader)
      : this.listView(t, shown, search);
    const said = this.panel.said;
    return v_flex()
      .id("notes-root")
      .size_full()
      .min_h(0)
      .bg(t.canvas)
      .text_color(t.foreground)
      .text_size(12)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(this.header(t, shown, search))
      .child(this.searchRow(t, search))
      .when(Boolean(store.error), (el) =>
        el.child(this.notice(t, `Couldn't read this repository's notes: ${store.error}`, true)),
      )
      .child(body)
      .when(Boolean(said), (el) => el.child(this.notice(t, said.text, said.warn)));
  }

  // ---- the keys ----

  /** The list's keys: the cursor, what is under it, the way back, and the search field. */
  onKey(e, cx) {
    const key = e.key;
    const panel = this.panel;
    // While the field has the keyboard it keeps it: Escape clears it, then leaves it.
    if (this.typing) {
      if (key !== "escape") return;
      if (panel.query) {
        this.input.set_value("");
        panel.query = "";
        panel.hits = null;
        panel.asked = null;
      } else this.handle.focus();
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "/") {
      this.input.focus();
      cx.stop_propagation();
      return;
    }
    const back = key === "escape" || key === "left" || key === "backspace";
    if (back) {
      if (panel.reader) {
        panel.reader = null;
        panel.said = null;
        cx.stop_propagation();
        cx.notify();
        return;
      }
      if (panel.query) {
        this.input.set_value("");
        panel.query = "";
        panel.hits = null;
        panel.asked = null;
        cx.stop_propagation();
        cx.notify();
        return;
      }
    }
    const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
    if (step) {
      // Reading is walking too: the next note is read in place, as `/notes` does. A folder row has
      // no words, so a note being read moves on through notes only.
      controller().move(panel, step, Boolean(panel.reader));
      if (panel.reader) controller().enter(this.spawnFor(cx), panel);
      this.reveal(panel.cursor);
      cx.stop_propagation();
      cx.notify();
      return;
    }
    // Right opens the folder the keys are on, and then steps into it; left closes it, and then
    // steps out to the folder that holds it.
    if (key === "right" || key === "l") {
      controller().right(panel);
      this.reveal(panel.cursor);
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "left" || key === "h") {
      controller().left(panel);
      this.reveal(panel.cursor);
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "enter") {
      if (controller().enter(this.spawnFor(cx), panel)) {
        this.takeKeys();
        this.reveal(panel.cursor);
      }
      cx.stop_propagation();
      cx.notify();
    }
  }

  /**
   * Hands the list the keyboard, unless it has it: the tab is not `focusable`, so a press is what
   * gives it. Asking only when it is elsewhere keeps a click from changing focus needlessly.
   */
  takeKeys() {
    if (!this.handle.is_focused()) this.handle.focus();
  }

  /** Scrolls the row the keyboard is on into view, when the list drew it. */
  reveal(id) {
    const at = this.rowAt.get(id);
    if (at === undefined) return;
    this.scroll.scroll_to_item(at);
  }

  // ---- following the space ----

  /** One look at what is followed: a switch, the tab being opened, or a load gone stale. */
  tick(cx) {
    controller().tick(this.spawnFor(cx));
    this.syncWatch(cx);
  }

  /** Links the followed folder and lists its store, asking about the link now if the tab opened. */
  load(cx, fresh = false) {
    controller().load(this.spawnFor(cx), fresh);
    this.syncWatch(cx);
  }

  /** Watches the store itself, so a note an agent writes shows up as it is written. */
  syncWatch(cx) {
    const dir = store.shelf;
    // Only the feed watches: one loop for both copies, and one task for each store it follows.
    if (this.feed !== true) return;
    if (!dir) {
      store.watched = null;
      return;
    }
    if (store.watched === dir) return;
    store.watched = dir;
    cx.spawn(async (cx) => {
      try {
        while (store.watched === dir) {
          await watchFolder(dir);
          if (store.watched !== dir) return;
          store.at = 0;
          this.tick(cx);
        }
      } catch {
        if (store.watched === dir) store.watched = null;
      }
    });
  }

  // ---- search, and what the tab was told ----

  find(cx) {
    controller().find(this.spawnFor(cx), this.panel);
    this.takeKeys();
  }

  /** What the tab's own answers are about: asked again when the store or the folder moves. */
  revalidate(cx) {
    controller().revalidate(this.spawnFor(cx), this.panel);
  }

  // ---- actions ----

  /** Reads a note in place; an HTML one is not read here, as in `/notes`. */
  read(note, cx) {
    controller().read(this.spawnFor(cx), this.panel, note);
    this.takeKeys();
    this.reveal(note.id);
  }

  /** Hands a note to your editor, or an HTML note to the browser, through `open.json`. */
  hand(note, way, cx) {
    controller().hand(this.spawnFor(cx), this.panel, note, way);
  }

  clear(cx) {
    this.input.set_value("");
    this.panel.query = "";
    this.panel.hits = null;
    this.panel.asked = null;
    cx.notify();
  }

  // ---- drawing: the panel's own ----

  /** Which repository, and how much is in it: one line that says what the list below is. */
  header(t, snapshot, search) {
    const heading = headingOf(snapshot);
    const count = search.state === "found" ? "" : heading.count;
    return (
      h_flex()
        .id("notes-head")
        .flex_none()
        .h(38)
        .px(10)
        .gap(8)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .child(
          div()
            .min_w(0)
            .truncate()
            .text_size(13)
            .font_semibold()
            .text_color(t.foreground)
            .tooltip(snapshot?.cwd ?? "")
            .child(heading.title),
        )
        .when(Boolean(count), (el) =>
          el.child(div().flex_none().text_size(11).text_color(t.dim).child(count)),
        )
        .child(div().flex_1())
        // One control, named for what it does now: after a walk down the tree it closes it again,
        // and on the roots it opens everything.
        .when(Boolean(snapshot?.groups.length), (el) =>
          el.child(
            h_flex()
              .id("notes-fold-all")
              .h(20)
              .px(6)
              .flex_none()
              .items_center()
              .rounded(4)
              .text_size(10.5)
              .text_color(t.muted)
              .cursor_pointer()
              .tooltip(
                this.panel.opened.length ? "Close every folder" : "Open every folder in this tree",
              )
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => {
                if (this.panel.opened.length) controller().collapseAll(this.panel);
                else controller().expandAll(this.panel);
                this.takeKeys();
                cx.notify();
              })
              .child(this.panel.opened.length ? "Collapse all" : "Expand all"),
          ),
        )
    );
  }

  searchRow(t, search) {
    const busy = search.state === "waiting" || search.state === "looking";
    return (
      h_flex()
        .id("notes-search")
        .flex_none()
        .h(30)
        .mx(10)
        .mt(8)
        .px(8)
        .gap(6)
        .items_center()
        .rounded(8)
        .bg(t.background)
        // A press in the field is the field's: the panel does not take the keyboard back on it.
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(svg(ICON("search")).size(12).flex_none().text_color(t.dim))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .child(Input.new(this.input).h(26).text_size(12).text_color(t.foreground)),
        )
        .when(busy, (el) =>
          el.child(svg(ICON("spinner")).size(11).flex_none().text_color(t.dim).spin(900)),
        )
        .when(!busy && Boolean(this.panel.query), (el) =>
          el.child(
            div()
              .id("notes-clear")
              .size(16)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(4)
              .text_color(t.dim)
              .cursor_pointer()
              .tooltip("Clear the search")
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => this.clear(cx))
              .child(svg(ICON("x")).size(11)),
          ),
        )
    );
  }

  hint(t, text) {
    return div().py(8).text_size(11.5).text_color(t.dim).whitespace_normal().child(text);
  }

  /** A line at the panel's inset, for what is said beside the list rather than in it. */
  strip(t, text, warn = false) {
    return div()
      .px(10)
      .py(2)
      .child(this.notice(t, text, warn));
  }

  /** What a step had to say: a link's notice quietly, a failure in the warning colour. */
  notice(t, text, warn = false) {
    return div()
      .py(6)
      .text_size(11.5)
      .text_color(warn ? t.blocked : t.muted)
      .whitespace_normal()
      .child(text);
  }

  // ---- drawing: the tree ----

  listView(t, snapshot, search) {
    const rows = [];
    const tree = controller().rows(this.panel);
    const hits =
      search.state === "found" ? new Map(search.found.hits.map((hit) => [hit.note.id, hit])) : null;
    if (!snapshot) rows.push(this.hint(t, "Reading this repository's store…"));
    else if (snapshot.unsupported) rows.push(this.notice(t, snapshot.unsupported));
    else if (search.state === "waiting" || search.state === "looking")
      rows.push(this.looking(t, search));
    else if (search.state === "none") rows.push(...this.nothing(t, search));
    else {
      if (snapshot.notice) rows.push(this.notice(t, snapshot.notice));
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
                  search.found.hits.length === 1
                    ? "1 match"
                    : `${search.found.hits.length} matches`,
                ),
            ),
        );
      else rows.push(...this.empty(t, snapshot));
      for (const row of tree) {
        this.rowAt.set(row.id, rows.length);
        rows.push(this.treeRow(t, row, hits));
      }
      if (search.state === "found" && search.found.held)
        rows.push(
          this.hint(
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
        .track_scroll(this.scroll)
        // The keyboard comes after the click that was meant, on the release: what the click opened is
        // opened first, and the keys are the tree's from then on.
        .on_click(() => this.takeKeys())
        .children(rows)
    );
  }

  /** What stands in for rows when the store has none: why, and where notes would be written. */
  empty(t, snapshot) {
    const empty = !snapshot.groups.length;
    if (snapshot.place === "outside")
      return [this.hint(t, "This folder is in no git repository, so it has no store.")];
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
      return [this.hint(t, "Follow a folder in a git repository to see its notes.")];
    return [];
  }

  /**
   * One row of the tree: a folder with what it holds and a chevron, or a note with its kind and
   * age — and, when a search found it, the line that matched under it. A row's depth sets it in
   * under its folder; nothing repeats the path, which the folders above it already say.
   */
  treeRow(t, row, hits) {
    const node = row.node;
    const root = row.depth === 0;
    const cursor = this.panel.cursor === row.id;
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
          controller().clickFolder(this.panel, row.id);
          this.takeKeys();
          this.reveal(this.panel.cursor);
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
    const path = pathOf(controller().following().shown?.groups ?? [], node.note) ?? node.name;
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
      .on_click((_e, cx) => this.read(node.note, cx))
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

  looking(t, search) {
    return h_flex()
      .flex_none()
      .py(10)
      .gap(GAP)
      .items_center()
      .child(svg(ICON("spinner")).size(12).text_color(t.muted).spin(900))
      .child(div().text_size(11.5).text_color(t.muted).child(`Searching for “${search.query}”`));
  }

  /** Nothing in this repository holds the words: say so, and say what the search looked at. */
  nothing(t, search) {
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
        ? [
            this.hint(
              t,
              `Read the text of ${search.scanned} notes; any others matched by name only.`,
            ),
          ]
        : []),
    ];
  }

  // ---- drawing: the reader ----

  readView(t, snapshot, reader) {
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
      .on_click(() => this.takeKeys())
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
                this.panel.reader = null;
                this.panel.said = null;
                this.handle.focus();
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
                this.hand(note, "browser", cx),
              ),
            ),
          )
          .child(
            action("notes-editor", ICON("square-pen"), "Open in editor", (_e, cx) =>
              this.hand(note, "app", cx),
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
          .track_scroll(this.bodyScroll)
          .children(this.bodyRows(t, note, body)),
      );
  }

  bodyRows(t, note, body) {
    if (note.kind === "html")
      return [
        this.hint(t, "An HTML note is opened in the browser or your editor, not read in here."),
      ];
    if (!body) return [this.hint(t, "Reading…")];
    if ("problem" in body) return [this.notice(t, body.problem, true)];
    if (!body.text.trim()) return [this.hint(t, "This note is empty.")];
    // The search's words are painted where they sit, and the first is brought into view once per
    // note and query: Herdr scrolls only to a child, so a see-through one stands where it is.
    const ranges = matchRanges(body.text, this.panel.query);
    const view = TextView.markdown("notes-md", body.text)
      .id("notes-md")
      .selectable(true)
      .text_size(12)
      .text_color(t.foreground);
    for (const { start, end } of ranges) view.highlight_range(start, end, t.selection);
    const rows = [
      // A line of text is read at a comfortable measure, however wide the panel is.
      div().max_w(720).child(view),
    ];
    const key = ranges.length ? `${note.id}\n${this.panel.query.trim()}` : null;
    if (key !== this.scrolledTo) {
      const total = this.bodyScroll.content_size().height;
      const span = this.bodyScroll.viewport_size().height;
      if (!key) this.scrolledTo = null;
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
        this.bodyScroll.scroll_to_item(rows.length - 1);
        this.scrolledTo = key;
        this.tries = 0;
      } else if (this.tries++ < 20) {
        // The first frame of a note has no size yet: look again once it has one.
        this.cx.spawn(async (cx) => {
          await cx.sleep(100);
          cx.notify();
        });
      }
    }
    return rows;
  }
}
