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
} from "herdr";
import { age, MEMORY } from "./shelf.js";
import { clean } from "./clean.js";
import { createNotes, followKey, followOf, pathOf } from "./work.js";
import { createController, createPanel, store } from "./controller.js";
import { groupFacts, headingOf, searchState, splitPath } from "./present.js";
import { herdrHost, shellEnv } from "./host.js";

/** The app's own marks: chevrons, the spinner and the search lens are drawn from here. */
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
/** This tab's own: a note, and an HTML note. */
const OWN = (name) => `mods/notes/${name}.svg`;
/** How often a copy looks: a space switch, a clear, or a search to ask again is noticed within a second. */
const TICK = 1000;
/** The wait before a search runs while the query is still being typed. */
const TYPING = 160;
/** The words of the list start at the mark column; the marks at the panel's edge. */
const MARK = 14;
const GAP = 8;
/** Rows that carry a folder above the file are taller, and name it on a second line. */
const ROW = 30;
const ROW_PATH = 42;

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
      const follow = followed();
      state().opened(follow);
      controller().publish(followKey(follow));
      this.load(cx, true);
      // The list and the note being read can change under the tab while it is open; the answers it
      // was given belong to one revision of the store, and are asked for again when it moves.
      cx.timer.every(TICK, (cx) => this.revalidate(cx));
      return;
    }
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
      controller().move(panel, step);
      // Reading is walking too: the next note is read in place, as `/notes` does.
      if (panel.reader) controller().openCursor(this.spawnFor(cx), panel);
      this.reveal(panel.cursor);
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "enter") {
      if (controller().openCursor(this.spawnFor(cx), panel)) {
        this.handle.focus();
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
    return h_flex()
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
      .child(div().flex_1());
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

  // ---- drawing: the list ----

  listView(t, snapshot, search) {
    const rows = [];
    if (!snapshot) rows.push(this.hint(t, "Reading this repository's store…"));
    else if (snapshot.unsupported) rows.push(this.notice(t, snapshot.unsupported));
    else if (search.state === "idle") rows.push(...this.shelves(t, snapshot));
    else if (search.state === "found") rows.push(...this.results(t, search.found, snapshot));
    else if (search.state === "none") rows.push(...this.nothing(t, search));
    else rows.push(this.looking(t, search));
    return (
      v_flex()
        .id("notes-list")
        .flex_1()
        .min_h(0)
        .py(6)
        .px(10)
        .gap(1)
        .overflow_y_scrollbar()
        .track_scroll(this.scroll)
        // The keyboard comes after the click that was meant, on the release: what the click opened is
        // opened first, and the keys are the list's from then on.
        .on_click(() => this.takeKeys())
        .children(rows)
    );
  }

  /** The store as the list draws it: the folders, and the notes under each. */
  shelves(t, snapshot) {
    const rows = [];
    if (snapshot.notice) rows.push(this.notice(t, snapshot.notice));
    const folded = this.panel.folded;
    const empty = !snapshot.groups.length;
    if (snapshot.place === "outside")
      rows.push(this.hint(t, "This folder is in no git repository, so it has no store."));
    else if (empty && snapshot.place === "store")
      rows.push(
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
      );
    // No folder at all (a window with no space yet): nothing to say about a store.
    else if (empty && !snapshot.cwd && !snapshot.notice)
      rows.push(this.hint(t, "Follow a folder in a git repository to see its notes."));
    for (const group of snapshot.groups) {
      rows.push(this.groupHead(t, group, folded.includes(group.label)));
      if (folded.includes(group.label)) continue;
      for (const note of group.notes) {
        this.rowAt.set(note.id, rows.length);
        rows.push(this.noteRow(t, note, group.label));
      }
    }
    return rows;
  }

  groupHead(t, group, folded) {
    const facts = groupFacts(group);
    return h_flex()
      .id(`notes-group-${group.label}`)
      .flex_none()
      .h(26)
      .mt(4)
      .gap(GAP)
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .tooltip(`${folded ? "Open" : "Fold"} ${group.label} · ${facts.tooltip}`)
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        controller().fold(this.panel, group.label);
        cx.notify();
      })
      .child(
        svg(ICON(folded ? "chevron-right" : "chevron-down"))
          .size(MARK)
          .flex_none()
          .text_color(t.dim),
      )
      .child(
        div()
          .min_w(0)
          .truncate()
          .text_size(11.5)
          .font_semibold()
          .text_color(t.muted)
          .child(group.label),
      )
      .when(group.label === MEMORY, (el) =>
        el.child(div().flex_none().text_size(10.5).text_color(t.dim).child("read-only")),
      )
      .child(div().flex_1())
      .when(Boolean(facts.count), (el) =>
        el.child(div().flex_none().text_size(11).text_color(t.dim).child(String(facts.count))),
      )
      .when(Boolean(facts.others), (el) =>
        el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(`+${facts.others}`)),
      );
  }

  /** One note: its kind, its file, the folders under the group's above it, and its age. */
  noteRow(t, note, label) {
    const { base, parent } = splitPath(note.name);
    const cursor = this.panel.cursor === note.id;
    const path = label === MEMORY ? `${MEMORY}/${note.name}` : `${label}/${note.name}`;
    return v_flex()
      .id(`notes-${note.id}`)
      .flex_none()
      .h(parent ? ROW_PATH : ROW)
      .gap(1)
      .justify_center()
      .rounded(6)
      .cursor_pointer()
      .when(cursor, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .tooltip(path)
      .on_click((_e, cx) => this.read(note, cx))
      .child(
        h_flex()
          .gap(GAP)
          .items_center()
          .child(
            svg(note.kind === "html" ? OWN("html") : OWN("note"))
              .size(MARK)
              .flex_none()
              .text_color(cursor ? t.muted : t.dim),
          )
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(base))
          .child(
            div()
              .flex_none()
              .text_size(11)
              .text_color(t.dim)
              .child(age(Date.now() - note.at)),
          ),
      )
      .when(Boolean(parent), (el) =>
        el.child(
          div()
            .pl(MARK + GAP)
            .truncate()
            .text_size(10.5)
            .text_color(t.dim)
            .child(parent),
        ),
      );
  }

  // ---- drawing: the search ----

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

  results(t, found, shown) {
    const rows = [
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
            .child(found.hits.length === 1 ? "1 match" : `${found.hits.length} matches`),
        )
        .child(div().flex_1()),
    ];
    for (const hit of found.hits) {
      const { base, parent } = splitPath(pathOf(shown.groups, hit.note) ?? hit.path);
      this.rowAt.set(hit.note.id, rows.length);
      rows.push(
        v_flex()
          .id(`notes-hit-${hit.note.id}`)
          .flex_none()
          .py(6)
          .gap(1)
          .rounded(6)
          .cursor_pointer()
          .when(this.panel.cursor === hit.note.id, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .tooltip(hit.path)
          .on_click((_e, cx) => this.read(hit.note, cx))
          .child(
            h_flex()
              .gap(GAP)
              .items_center()
              .child(
                svg(hit.note.kind === "html" ? OWN("html") : OWN("note"))
                  .size(MARK)
                  .flex_none()
                  .text_color(t.dim),
              )
              .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(base))
              .child(
                div()
                  .flex_none()
                  .text_size(11)
                  .text_color(t.dim)
                  .child(age(Date.now() - hit.note.at)),
              ),
          )
          .child(
            h_flex()
              .pl(MARK + GAP)
              .gap(6)
              .items_center()
              .child(
                div()
                  .flex_none()
                  .text_size(10.5)
                  .text_color(t.dim)
                  .child(parent ?? ""),
              )
              .when(Boolean(hit.snippet), (el) =>
                el.child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .truncate()
                    .text_size(10.5)
                    .text_color(t.muted)
                    .child(hit.snippet),
                ),
              ),
          ),
      );
    }
    if (found.held)
      rows.push(
        this.hint(t, `Read the text of ${found.scanned} notes; any others matched by name only.`),
      );
    return rows;
  }

  // ---- drawing: the reader ----

  readView(t, snapshot, reader) {
    const { note, body } = reader;
    const path = snapshot ? pathOf(snapshot.groups, note) : note.name;
    const { base, parent } = splitPath(path);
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
          .overflow_y_scrollbar()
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
    return [
      // A line of text is read at a comfortable measure, however wide the panel is.
      div()
        .max_w(720)
        .child(
          TextView.markdown("notes-md", body.text)
            .id("notes-md")
            .selectable(true)
            .text_size(12)
            .text_color(t.foreground),
        ),
    ];
  }
}
