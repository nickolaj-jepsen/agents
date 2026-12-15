// The Notes tab: the shown repository's store beside the work queue — a heading that says which
// repository it is and how much is in it, its folders with what each holds, the notes under them,
// a search over names and text, and a note read in place. One copy (the layout's 0px `feed` block)
// follows the shown space, links the store and publishes how many notes were written since the
// repository was first seen; every copy reads the same module-level state. What the tab does is in
// `controller.js`, how a list is presented is in `present.js`, and this file draws it.
import { View, div, svg } from "gpui-kit";
import { ScrollHandle, h_flex, v_flex, Input, InputState } from "gpui-base";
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
  closeOverlay,
  run,
} from "herdr";
import { createNotes, followKey, followOf } from "./work.js";
import { createController, createPanel, floating, store } from "./controller.js";
import { headingOf, searchState } from "./present.js";
import { herdrHost, shellEnv } from "./host.js";
import { shownTabs, tabOf } from "./tabs.js";
import { LISTS } from "./lists/index.js";
import { drawWindow, openFloating } from "./window.js";
import { ICON, TAB_BAR } from "./ui.js";
/** How often a copy looks: a space switch, a clear, or a search to ask again is noticed within a second. */
const TICK = 1000;
/** The wait before a search runs while the query is still being typed. */
const TYPING = 160;
/** How often the floating reader looks at the note it shows: a new one is drawn within this. */
const WATCH = 250;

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
    this.window = Boolean(props()?.reader);
    if (this.window) {
      this.cx = cx;
      if (checking()) return;
      this.seen = floating.reader;
      // The copy that opened the window reads the note; this one draws each new record of it, and
      // closes when there is none: the note was deleted, or the repository is another.
      cx.timer.every(WATCH, (cx) => {
        controller().follow(this.spawnFor(cx), floating);
        if (!floating.reader) return this.closeWindow();
        if (floating.reader !== this.seen) {
          this.seen = floating.reader;
          cx.notify();
        }
      });
      return;
    }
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

  /** The steps, for the list and reader modules. */
  ctl() {
    return controller();
  }

  /** Closes the floating reader this copy is. */
  closeWindow() {
    floating.reader = null;
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  /**
   * Herdr's hook, when this copy goes: a window replaced by the next note's is not the reader
   * closing, so nothing of `floating` is dropped here.
   */
  async close() {
    if (this.window && floating.overlay === props()?.overlay) floating.overlay = null;
  }

  /**
   * Opens a note in the floating reader. The press that asked for it took the keyboard from the
   * terminal; it goes back to the terminal that had it.
   */
  float(note) {
    const terminal = focused()?.terminal;
    openFloating(controller(), this.spawnFor(this.cx), note);
    if (terminal) run("pane.focus", { terminal });
  }

  render() {
    if (this.feed) return div();
    const t = theme();
    shared("notes"); // redraw with the feed
    if (this.window) return drawWindow(this, t, () => this.closeWindow());
    // The list drawn is the one read for the folder followed now: anything else is asking again.
    const shown = controller().following().shown;
    // The reader is drawn only for the repository it was opened in, and for a note still in this
    // one; `readerIn` says which, so the note's path alone never stands for another repository's.
    const reading = controller().readerIn(this.panel);
    const search = searchState(this.panel, shown);
    this.rowAt = new Map();
    // A search's answer is drawn as Files draws it, whichever list is shown.
    const tab = this.listShown(search);
    const body = LISTS[tab].draw(this, t, {
      shown,
      search,
      reading: tab === "files" ? reading : null,
    });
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
      .child(this.tabBar(t))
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
    const shown = controller().following().shown;
    const tab = this.listShown(searchState(panel, shown));
    if (back) {
      if (tab === "files" && panel.reader) {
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
    if (LISTS[tab].key(this, key, cx)) {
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
        .when(Boolean(snapshot?.groups.length) && this.listShown(search) === "files", (el) =>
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
                this.panel.tabs.files.opened.length
                  ? "Close every folder"
                  : "Open every folder in this tree",
              )
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => {
                if (this.panel.tabs.files.opened.length) controller().collapseAll(this.panel);
                else controller().expandAll(this.panel);
                this.takeKeys();
                cx.notify();
              })
              .child(this.panel.tabs.files.opened.length ? "Collapse all" : "Expand all"),
          ),
        )
    );
  }

  /** The list the body draws: the tab chosen, or Files while a search's answer is drawn. */
  listShown(search) {
    return search.state === "idle" ? tabOf(this.panel) : "files";
  }

  /** One tab a list, in the registry's order; the one shown is filled. */
  tabBar(t) {
    const active = tabOf(this.panel);
    return h_flex()
      .id("notes-tabs")
      .flex_none()
      .h(TAB_BAR)
      .mx(10)
      .mt(6)
      .px(3)
      .gap(2)
      .items_center()
      .rounded(8)
      .bg(t.background)
      .children(
        shownTabs().map((tab) =>
          h_flex()
            .id(`notes-tab-${tab.id}`)
            .h(24)
            .px(8)
            .flex_none()
            .items_center()
            .rounded(6)
            .text_size(12)
            .when(tab.id === active, (el) => el.bg(t.selected).text_color(t.foreground))
            .when(tab.id !== active, (el) => el.text_color(t.muted))
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => {
              this.panel.tab = tab.id;
              cx.notify();
            })
            .child(tab.label),
        ),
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
}
