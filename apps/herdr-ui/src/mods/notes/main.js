// The Notes tab: the shown repository's store beside the work queue, listed as `/notes` lists it —
// its folders, each note with its age, a search over names and text, and a note read in place.
// One copy (the layout's 0px `feed` block) follows the shown space, links the store and publishes
// how many notes were written since the repository was first seen; every copy reads the same
// module-level state and redraws when the feed publishes `shared("notes")`. What the tab does is in
// `controller.js`; this file asks it, and draws what it says.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, TextView } from "gpui-base";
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
import { age, artefactsLabel, MEMORY } from "./shelf.js";
import { clean } from "./clean.js";
import { createNotes, followKey, followOf, pathOf } from "./work.js";
import { createController, createPanel, store } from "./controller.js";
import { herdrHost, shellEnv } from "./host.js";

const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
/** How often a copy looks: a space switch, a clear, or a search to ask again is noticed within a second. */
const TICK = 1000;
/** The wait before a search runs while the query is still being typed. */
const TYPING = 160;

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
    return v_flex()
      .id("notes-root")
      .size_full()
      .min_h(0)
      .gap(8)
      .bg(t.canvas)
      .text_color(t.foreground)
      .text_size(12)
      .child(this.searchRow(t))
      .child(reading ? this.readView(t, reading.shown, reading.reader) : this.listView(t, shown));
  }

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
  }

  /** What the tab's own answers are about: asked again when the store or the folder moves. */
  revalidate(cx) {
    controller().revalidate(this.spawnFor(cx), this.panel);
  }

  // ---- actions ----

  /** Reads a note in place; an HTML one is not read here, as in `/notes`. */
  read(note, cx) {
    controller().read(this.spawnFor(cx), this.panel, note);
  }

  /** Hands a note to your editor, or an HTML note to the browser, through `open.json`. */
  hand(note, way, cx) {
    controller().hand(this.spawnFor(cx), this.panel, note, way);
  }

  // ---- drawing ----

  searchRow(t) {
    return h_flex()
      .flex_none()
      .h(30)
      .px(8)
      .gap(6)
      .items_center()
      .rounded(8)
      .bg(t.background)
      .child(svg(ICON("search")).size(12).flex_none().text_color(t.dim))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .child(Input.new(this.input).h(26).text_size(12).text_color(t.foreground)),
      )
      .when(Boolean(this.panel.query), (el) =>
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
            .on_click((_e, cx) => {
              this.input.set_value("");
              this.panel.query = "";
              this.panel.hits = null;
              this.panel.asked = null;
              cx.notify();
            })
            .child(svg(ICON("x")).size(11)),
        ),
      );
  }

  listView(t, snapshot) {
    const rows = [];
    if (store.error)
      rows.push(this.notice(t, `Couldn't read this repository's notes: ${store.error}`, true));
    if (!snapshot) rows.push(this.hint(t, "Loading…"));
    else if (snapshot.unsupported) rows.push(this.hint(t, snapshot.unsupported));
    else if (this.panel.query.trim()) rows.push(...this.results(t, snapshot));
    else {
      if (snapshot.notice) rows.push(this.notice(t, snapshot.notice));
      const empty = !snapshot.groups.length;
      if (snapshot.place === "outside")
        rows.push(this.hint(t, "This folder is in no git repository, so it has no store."));
      else if (empty && snapshot.place === "store")
        rows.push(
          this.hint(t, "No notes yet. What an agent writes under .agents/store shows up here."),
        );
      // No folder at all (a window with no space yet): nothing to say about a store.
      else if (empty && !snapshot.cwd && !snapshot.notice)
        rows.push(this.hint(t, "Follow a folder in a git repository to see its notes."));
      for (const group of snapshot.groups) {
        rows.push(this.groupHead(t, group));
        for (const note of group.notes) rows.push(this.row(t, note, group.label));
      }
    }
    if (this.panel.said) rows.push(this.notice(t, this.panel.said.text, this.panel.said.warn));
    return v_flex().id("notes-list").flex_1().min_h(0).gap(2).overflow_y_scrollbar().children(rows);
  }

  hint(t, text) {
    return div().px(4).py(8).text_size(11.5).text_color(t.dim).whitespace_normal().child(text);
  }

  /** What a step had to say: a link's notice quietly, a failure in the warning colour. */
  notice(t, text, warn = false) {
    return div()
      .px(4)
      .py(6)
      .text_size(11.5)
      .text_color(warn ? t.blocked : t.muted)
      .whitespace_normal()
      .child(text);
  }

  groupHead(t, group) {
    const artefacts = artefactsLabel(group.artefacts);
    return h_flex()
      .flex_none()
      .h(24)
      .mt(4)
      .px(4)
      .gap(6)
      .items_center()
      .text_size(11.5)
      .font_semibold()
      .text_color(t.muted)
      .child(div().min_w(0).truncate().child(group.label))
      .when(group.label === MEMORY, (el) =>
        el.child(div().font_normal().text_size(10.5).text_color(t.dim).child("read-only")),
      )
      .child(div().flex_1())
      .when(Boolean(artefacts), (el) =>
        el.child(div().font_normal().text_size(10.5).text_color(t.dim).child(artefacts)),
      );
  }

  row(t, note, label) {
    return h_flex()
      .id(`notes-${note.id}`)
      .flex_none()
      .h(30)
      .px(8)
      .gap(8)
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .tooltip(`${label === MEMORY ? `${MEMORY}/` : `${label}/`}${note.name}`)
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.read(note, cx))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(note.name))
      .child(
        div()
          .flex_none()
          .text_size(11)
          .text_color(t.dim)
          .child(age(Date.now() - note.at)),
      );
  }

  results(t, snapshot) {
    // An answer about another folder or another revision of the store is not drawn, and its rows
    // cannot be pressed: the list shows that it is asking again.
    const key = followKey(followed());
    const panel = this.panel;
    const found =
      panel.hits && panel.hits.key === key && panel.hits.rev === snapshot?.rev ? panel.hits : null;
    if (!found) return [this.hint(t, "Searching…")];
    if (!found.hits.length)
      return [this.hint(t, `No note matches “${clean(panel.query.trim())}”.`)];
    const rows = [
      h_flex()
        .flex_none()
        .h(24)
        .mt(4)
        .px(4)
        .gap(6)
        .items_center()
        .text_size(11.5)
        .font_semibold()
        .text_color(t.muted)
        .child(found.hits.length === 1 ? "1 match" : `${found.hits.length} matches`),
    ];
    for (const hit of found.hits)
      rows.push(
        v_flex()
          .id(`notes-hit-${hit.note.id}`)
          .flex_none()
          .px(8)
          .py(6)
          .gap(2)
          .rounded(6)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.read(hit.note, cx))
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(12.5)
                  .text_color(hit.where === "name" ? t.foreground : t.muted)
                  .child(hit.path),
              )
              .child(
                div()
                  .flex_none()
                  .text_size(11)
                  .text_color(t.dim)
                  .child(age(Date.now() - hit.note.at)),
              ),
          )
          .when(Boolean(hit.snippet), (el) =>
            el.child(
              div()
                .text_size(11)
                .line_height("15px")
                .text_color(t.dim)
                .whitespace_normal()
                .child(hit.snippet),
            ),
          ),
      );
    if (found.held)
      rows.push(
        this.hint(t, `Searched the text of ${found.scanned} notes; any others by name only.`),
      );
    return rows;
  }

  readView(t, snapshot, reader) {
    const { note, body } = reader;
    const path = snapshot ? pathOf(snapshot.groups, note) : note.name;
    const action = (id, label, onClick) =>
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
        .child(label);
    return v_flex()
      .id("notes-reader")
      .flex_1()
      .min_h(0)
      .gap(6)
      .child(
        h_flex()
          .flex_none()
          .h(24)
          .gap(8)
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
                cx.notify();
              })
              .child(svg(ICON("chevron-left")).size(11))
              .child("Back"),
          )
          .child(div().flex_1().min_w(0).truncate().text_size(12).font_medium().child(path))
          .child(
            div()
              .flex_none()
              .text_size(11)
              .text_color(t.dim)
              .child(age(Date.now() - note.at)),
          ),
      )
      .child(
        h_flex()
          .flex_none()
          .gap(6)
          .items_center()
          .when(note.kind === "html", (el) =>
            el.child(
              action("notes-browser", "Open in browser", (_e, cx) =>
                this.hand(note, "browser", cx),
              ),
            ),
          )
          .child(action("notes-editor", "Open in editor", (_e, cx) => this.hand(note, "app", cx))),
      )
      .when(Boolean(this.panel.said), (el) =>
        el.child(this.notice(t, this.panel.said.text, this.panel.said.warn)),
      )
      .child(div().flex_none().h(1).w_full().bg(t.border))
      .child(
        v_flex()
          .id("notes-body")
          .flex_1()
          .min_h(0)
          .gap(4)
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
      TextView.markdown("notes-md", body.text)
        .id("notes-md")
        .selectable(true)
        .text_size(12)
        .text_color(t.foreground),
    ];
  }
}
