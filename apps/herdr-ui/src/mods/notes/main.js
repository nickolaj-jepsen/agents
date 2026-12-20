// The Notes tab: the shown repository's store beside the work queue — a heading that says which
// repository it is and how much is in it, its folders with what each holds, the notes under them,
// a search over names and text; a note is read in the reader (`window.js`). One copy (the layout's 0px `feed` block)
// follows the shown space, links the store and publishes how many notes were written since the
// repository was first seen; every copy reads the same module-level state. What the tab does is in
// `controller.js`, how a list is presented is in `present.js`, and this file draws it.
import { View, div, svg } from "gpui-kit";
import {
  ScrollHandle,
  VirtualListScrollHandle,
  h_flex,
  v_flex,
  Input,
  InputState,
} from "gpui-base";
import {
  theme,
  props,
  spaces,
  panes,
  focused,
  terminals,
  shared,
  setShared,
  home,
  layout,
  watchFolder,
  checking,
  run,
} from "herdr";
import { readSession } from "@agents/herdr/session.ts";
import { ANTIGRAVITY_APP, SESSION } from "@agents/herdr/labels.ts";
import { readableOf } from "./colors.pure.js";
import { createNotes, followKey, followOf } from "./work.js";
import { createController, createPanel, store } from "./controller.js";
import { createReader, floating, place, restoreState, snapshotState } from "./reader-state.js";
import { headingOf, searchState } from "./present.js";
import { windowsHere } from "../../shared/windows.js";
import { handInWindows } from "./hand.js";
import { herdrHost, lookForMachine, notesMachine, shellEnv } from "./host.js";
import { badgeOf, listShown, shownTabs, tabOf } from "./tabs.js";
import * as searchList from "./lists/search.js";
import { marks } from "./reader-state.js";
import { LISTS } from "./lists/index.js";
import { revealIn } from "./lists/parts.js";
import { openFloating, readerWindow } from "./window.js";
import { openDocked, readerDock } from "./dock.js";
import { closeReader, takeReader, takeTab } from "./keys.js";
import { held } from "./keys.pure.js";
import { noticeFocus } from "./paste.js";
import { createHeal } from "./heal.pure.js";
import { arrangeOf, readerOf } from "./readers/index.js";
import { outlineOf } from "./readers/outline.pure.js";
import { siblingsOf } from "./readers/contents.pure.js";
import {
  HEADER,
  ICON,
  SEARCH_ROW,
  SEARCH_TOP,
  TAB_BAR,
  TAB_TOP,
  tabBar,
  AREA_PAD,
  ROW_PAD,
  tabWidth,
} from "./ui.js";
/** How often a copy looks: a space switch, a clear, or a search to ask again is noticed within a second. */
const TICK = 1000;
// Herdr 0.1.21 stops a view's `render` after about 50 ms (the strip "could not be re-rendered"),
// and a task's or a timer's run between two awaits after about 500 ms; loading a module may take
// longer. A draw works out at most DERIVE ms of what notes say, a task WORK ms at a time.
const DERIVE = 4;
const WORK = 40;
/** The wait before a search runs while the query is still being typed. */
const TYPING = 160;
/**
 * The copies of this mod that are not the panel or the feed, by the prop that asks for one: each
 * has its whole life cycle (`init`, `render`, `close`) in its own module.
 */
const COPIES = { reader: readerWindow, dock: readerDock };

let placed = false;
/** The reader's mode and contents state last across a restart: take them back once, and keep changes. */
function keepPlace() {
  if (placed) return;
  placed = true;
  restoreState(shared("notes.reader"));
  place.save = () => setShared("notes.reader", snapshotState());
}

/** The active Antigravity conversation id, read from the focused terminal's `agents.session` label. */
function activeAgySession() {
  const f = focused();
  const addr = f?.shown ?? f?.terminal ?? f?.agent;
  if (!addr) return undefined;
  const term = terminals().find((k) => k.address === addr);
  if (!term) return undefined;
  const app = term.report?.app ?? term.app;
  if (app !== ANTIGRAVITY_APP) return undefined;
  const session = readSession(term.labels?.[SESSION]);
  return session?.app === ANTIGRAVITY_APP ? session.id : undefined;
}

let notes;
/** The Notes tab's steps, made once the first copy runs: they ask the host for the home folder. */
const state = () => {
  if (notes) return notes;
  notes = createNotes({
    host: herdrHost(),
    home: home(),
    env: shellEnv,
    clock: () => Date.now(),
    artifactsDir: activeAgySession,
  });
  if (windowsHere()) notes.hand = handInWindows;
  return notes;
};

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
const followed = () => {
  const notesOn = notesMachine();
  const follow = followOf({ spaces: spaces(), panes: panes(), focused: focused(), notesOn });
  // Windows itself has no shell to read a store with: its folders are somewhere notes are not.
  return windowsHere() && !notesOn && !follow.machine ? { ...follow, machine: "Windows" } : follow;
};

let steps;
/**
 * The tab's steps, over the state this copy of the mod was given. Made once: a list asks for them
 * once per note, and making them anew each time cost a draw of Recent 800 times as much.
 */
const controller = () =>
  (steps ??= createController({
    notes: state,
    followed,
    openTab,
    share: setShared,
    clock: () => Date.now(),
    loaded: (spawn) => controller().catalogue(spawn),
  }));

/** The floating reader's steps, over the same notes and the folder the tab follows. */
const reader = () =>
  createReader({
    notes: state,
    following: () => controller().following(),
    clock: () => Date.now(),
    // A 40 KB report's outline, worked out in its first draw, took half of what Herdr allows one.
    // and the contents panel of a folder of 700 notes sorted them in it.
    prepare: (record, text, raw) => {
      if (text === undefined) return void siblingsOf(record.groups, record.note);
      const kind = readerOf(record.note);
      if (kind.prepare) kind.prepare(text, raw);
      else outlineOf(text, arrangeOf(record.note));
    },
  });

export default class Notes extends View {
  init(_props, cx) {
    this.async = cx; // for `settle`, which a draw starts
    this.heal = createHeal();
    this.rowsHeal = createHeal(); // a virtual list's rows, see `virtualArea`
    keepPlace();
    this.feed = Boolean(props()?.feed);
    this.copy = Object.entries(COPIES).find(([prop]) => props()?.[prop])?.[1] ?? null;
    if (this.copy) return this.copy.init(this, cx);
    if (!this.feed) {
      this.panel = createPanel();
      this.panel.askedAt = shared("notes.show")?.n ?? null; // a request of an earlier run is not new
      this.handle = cx.focus_handle();
      this.scroll = ScrollHandle.new();
      this.vscroll = VirtualListScrollHandle.new();
      this.searchScroll = VirtualListScrollHandle.new(); // a search has a handle of its own: the tab keeps its place
      this.revealing = null; // the virtual list drawn, for `reveal`
      this.cx = cx;
      this.typing = false;
      this.rowAt = new Map(); // a note's row in what the list drew, for the keyboard to find it
      this.input = InputState.new({ placeholder: "Search all notes" });
      this.input.on("change", (_e, cx) => {
        this.panel.query = this.input.value();
        this.panel.said = null;
        // The search runs when the typing stops; one that was already answered is not run again.
        cx.spawn(async (cx) => {
          await cx.sleep(TYPING);
          this.revalidate(cx);
        });
      });
      this.input.on("submit", (_e, cx) => this.submit(cx));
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
      cx.timer.every(TICK, (cx) => {
        this.mend(cx, `${this.panel.tab}|${this.panel.query}|${this.panelWidth}`);
        this.revalidate(cx);
      });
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
    const spawn = (work) =>
      cx.spawn(async (cx) => {
        try {
          await work(cx);
        } finally {
          cx.notify();
        }
      });
    // Whose tasks they are: they end with this copy (`close`).
    spawn.copy = this;
    return spawn;
  }

  /** The steps, for the list and reader modules. */
  ctl() {
    return controller();
  }

  /** Why the last read of the store failed, or null: lists say it instead of "Reading…". */
  storeError() {
    return controller().error();
  }

  /** The floating reader's steps, for the window and the dock. */
  reader() {
    return reader();
  }

  /** Herdr's hook, when this copy goes. */
  async close() {
    if (this.feed === true) controller().closeFeed();
    controller().abandon(this);
    this.copy?.close?.(this);
  }

  /**
   * Opens a note in the floating reader. A press took the keyboard from the terminal, and it goes
   * back to the terminal that had it; Enter in a list (`keys: "list"`) leaves it in the list.
   */
  float(note, cx, { keys = "terminal" } = {}) {
    const terminal = focused()?.terminal;
    // The mode used last; a dock that can't open here and now gives the window.
    marks.file = null; // words an earlier search marked are not this note's
    const docked = place.mode === "docked" && openDocked(this, note, cx);
    if (!docked) openFloating(this, note, cx);
    floating.drawn = docked ? "docked" : "floating";
    if (keys === "list") this.takeKeys();
    else if (terminal) run("pane.focus", { terminal });
  }

  render() {
    if (this.feed) return div();
    this.heal.begin(Date.now());
    this.rowsHeal.drop();
    const t = readableOf(theme());
    shared("notes"); // redraw with the feed
    // And when the reader asks for a note in Files; a timer's read of it was not seen to change.
    if (this.panel && !this.copy) this.takeShow();
    state().catalog.budget(DERIVE);
    try {
      const out = this.copy ? this.copy.render(this, t) : this.draw(t);
      // Herdr stops a draw that runs too long where nothing can catch it: a flag left open says so.
      this.heal.end();
      return out;
    } finally {
      // Outside a draw (keys, tasks, the dock's watch) the catalogue works out what is asked.
      state().catalog.budget();
      this.settle();
    }
  }

  /** Asks for a new draw when the last one, or its rows, began and never ended (see `heal.pure.js`). */
  mend(cx, key) {
    const now = Date.now();
    const whole = this.heal.mend(now, key);
    if (this.rowsHeal.mend(now, key) || whole) cx.notify();
  }

  /**
   * Has what the draw left to the catalogue worked out in a task, a slice at a time, then draws
   * again: the first draw over a large store would otherwise parse every note in one go.
   */
  settle() {
    const catalog = state().catalog;
    if (!catalog.owed() || this.settling || !this.async) return;
    this.settling = true;
    this.async.spawn(async (cx) => {
      try {
        // A task runs at once up to its first await: inside the draw that started it, without it.
        do await cx.sleep(1);
        while (catalog.work(WORK));
      } finally {
        // A step that threw is dropped from the queue (`work`); the rest is worked out next time.
        this.settling = false;
        cx.notify();
      }
    });
  }

  draw(t) {
    // The list drawn is the one read for the folder followed now: anything else is asking again.
    const shown = controller().following().shown;
    const search = searchState(this.panel, shown);
    this.rowAt = new Map();
    this.revealing = null;
    const tab = this.listShown(search);
    // Recent's dot clears only while Recent is what is drawn, not while a search's answer is.
    const searching = search.state !== "idle";
    store.list = searching ? "search" : tab;
    // A search's answer is drawn over whichever tab is chosen, which keeps its place beneath.
    const body = searching
      ? searchList.draw(this, t, { shown, search })
      : LISTS[tab].draw(this, t, { shown, search });
    const said = this.panel.said;
    // The link's word about a store that works (tracked, foreign, in the way): Files draws it itself.
    const otherNotice =
      !searching && tab !== "files" && shown?.place !== "none" ? (shown?.notice ?? null) : null;
    return (
      v_flex()
        .id("notes-root")
        .size_full()
        // What the terminal area has left of the window is what is left of the panel's width.
        .on_size_change((size, cx) => {
          // A list's rows are sized from the width, so a change is drawn at once.
          const changed = this.panelWidth !== undefined && this.panelWidth !== size.width;
          this.panelWidth = size.width;
          if (changed) cx.notify();
        })
        .min_h(0)
        .bg(t.canvas)
        .text_color(t.foreground)
        .text_size(12)
        .track_focus(this.handle)
        .on_key_down((e, cx) => this.onKey(e, cx))
        .child(this.header(t, shown, search))
        .child(this.searchRow(t, search))
        .child(this.tabBar(t, shown))
        .when(Boolean(otherNotice), (el) => el.child(this.strip(t, otherNotice)))
        .when(Boolean(controller().error()), (el) =>
          el.child(
            this.strip(t, `Couldn't read this repository's notes: ${controller().error()}`, true),
          ),
        )
        .child(body)
        .when(Boolean(said), (el) => el.child(this.strip(t, said.text, said.warn)))
    );
  }

  // ---- the keys ----

  /** The list's keys: the cursor, what is under it, the way back, and the search field. */
  onKey(e, cx) {
    const key = e.key;
    const panel = this.panel;
    // While the field has the keyboard it keeps it: Escape clears it, then leaves it.
    if (this.typing) {
      // Arrows walk the results while the field keeps its text.
      if (["up", "down"].includes(key) && panel.query.trim() && searchList.key(this, key, cx)) {
        cx.stop_propagation();
        cx.notify();
        return;
      }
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
    // ctrl, alt and the platform key are Herdr's: ctrl-shift-1 selects a space, ctrl-tab the next one.
    if (held(e.modifiers)) return;
    if (key === "/") {
      this.input.focus();
      cx.stop_propagation();
      return;
    }
    if (takeTab(this, e) || takeReader(this, e)) {
      cx.stop_propagation();
      cx.notify();
      return;
    }
    const back = key === "escape" || key === "left" || key === "backspace";
    const shown = controller().following().shown;
    const tab = this.listShown(searchState(panel, shown));
    if (back) {
      if (!panel.query.trim() && LISTS[tab].back?.(this, cx)) {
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
      // Nothing was left to go back from: Escape closes the reader that is open.
      if (key === "escape" && closeReader(this)) {
        cx.stop_propagation();
        cx.notify();
        return;
      }
    }
    const keys = panel.query.trim() ? searchList.key : LISTS[tab].key;
    if (keys(this, key, cx)) {
      cx.stop_propagation();
      cx.notify();
    }
  }

  /** Moves the panel to the note the reader asked for in Files, once; whether it did. */
  takeShow() {
    const before = this.panel.tab;
    if (!controller().takeFilesAsk(this.panel, shared("notes.show"))) return false;
    if (before !== this.panel.tab) LISTS[before]?.leave?.(this);
    return true;
  }

  /** Asks the panel to show a note in Files (see `takeFilesAsk`); this copy may be the reader's. */
  showInFiles(note) {
    setShared("notes.show", { id: note.id, n: Date.now() });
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
    if (this.revealing) revealIn(this.revealing, at);
    else this.scroll.scroll_to_item(at);
  }

  // ---- following the space ----

  /** One look at what is followed: a switch, the tab being opened, or a load gone stale. */
  tick(cx) {
    lookForMachine((work) => cx.spawn(work));
    controller().tick(this.spawnFor(cx));
    if (this.panel && this.takeShow()) cx.notify();
    this.syncWatch(cx);
    noticeFocus();
  }

  /** Links the followed folder and lists its store, asking about the link now if the tab opened. */
  load(cx, fresh = false) {
    controller().load(this.spawnFor(cx), fresh);
    this.syncWatch(cx);
  }

  /** Watches the store itself, so a note an agent writes shows up as it is written. */
  syncWatch(cx) {
    // Only the feed watches: one loop for both copies, and one task for each store it follows.
    if (this.feed !== true) return;
    controller().watch(
      (work) => cx.spawn(work),
      watchFolder,
      (cx) => this.tick(cx),
    );
  }

  // ---- search, and what the tab was told ----

  find(cx) {
    controller().find(this.spawnFor(cx), this.panel);
    this.takeKeys();
  }

  /** Enter in the field: the search is asked for now, and the result the cursor is on, or the first, opens. */
  submit(cx) {
    controller().find(this.spawnFor(cx), this.panel);
    if (!searchList.key(this, "enter", cx)) this.takeKeys();
  }

  /** What the tab's own answers are about: asked again when the store or the folder moves. */
  revalidate(cx) {
    controller().revalidate(this.spawnFor(cx), this.panel);
    controller().catalogue(this.spawnFor(cx));
    // Titles that came in since the last draw, from reads that answered one by one.
    const version = state().catalog.version();
    if (version !== this.titled) {
      this.titled = version;
      cx.notify();
    }
  }

  // ---- actions ----

  /**
   * Hands a note to your editor, or an HTML note to the browser, through `open.json`. What it says
   * goes where the copy has a place for it: the panel's notice, or the reader window's `saying`.
   */
  hand(note, way, cx) {
    controller().hand(this.spawnFor(cx), this.panel ?? this.saying, note, way);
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
    const action = LISTS[this.listShown(search)].action?.(this, t, { shown: snapshot, search });
    return h_flex()
      .id("notes-head")
      .flex_none()
      .h(HEADER)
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
      .when(Boolean(action), (el) => el.child(action));
  }

  /**
   * The list the body draws: the tab chosen, or while a search's answer is drawn and the chosen
   * list doesn't draw one, the first list that does.
   */
  listShown(search) {
    return listShown(
      this.panel,
      search.state,
      (id) => Boolean(LISTS[id].answersSearch),
      Object.keys(LISTS),
    );
  }

  /**
   * One tab a list, in the registry's order, each with its badge; the one shown is filled. A press
   * on a tab gives its list the keyboard.
   */
  tabBar(t, shown) {
    const active = tabOf(this.panel);
    const ctl = this.ctl();
    const cx = {
      shown,
      notes: shared("notes") ?? null,
      textOf: ctl.textOf,
      derive: ctl.derive,
      memo: ctl.memo,
      // `plansKept` is shared by the list and the tab's number, so both name the plans alike.
      entry: ctl.entry,
    };
    const panelWidth = this.panelWidth ?? 368;
    const badges = shownTabs().map((tab) => ({ label: tab.label, badge: badgeOf(tab, cx) }));
    const bar = tabBar(panelWidth, badges);
    return h_flex()
      .id("notes-tabs")
      .flex_none()
      .h(TAB_BAR)
      .mx(bar.inset)
      .mt(TAB_TOP)
      .px(bar.pad)
      .gap(bar.gap)
      .items_center()
      .rounded(8)
      .bg(t.background)
      .children(
        shownTabs().map((tab, i) => {
          const badge = badges[i].badge;
          return h_flex()
            .id(`notes-tab-${tab.id}`)
            .h(24)
            .w(tabWidth(tab.label, badge, panelWidth, badges))
            .flex_none()
            .gap(bar.boxed ? 4 : 2)
            .justify_center()
            .items_center()
            .rounded(6)
            .text_size(bar.text)
            .when(tab.id === active, (el) => el.bg(t.selected).text_color(t.foreground))
            .when(tab.id !== active, (el) => el.text_color(t.muted))
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => {
              // The list left forgets what it kept only until then (Fixes' Undo).
              if (this.panel.tab !== tab.id) LISTS[this.panel.tab]?.leave?.(this);
              this.panel.tab = tab.id;
              this.takeKeys();
              cx.notify();
            })
            .child(tab.label)
            .when(badge === "dot", (el) =>
              el.child(div().size(6).flex_none().rounded(3).bg(t.accent)),
            )
            .when(typeof badge === "number", (el) =>
              el.child(
                div()
                  .flex_none()
                  .when(bar.boxed, (d) => d.px(5).rounded(4).bg(t.border))
                  .text_size(bar.boxed ? 11 : 10)
                  .text_color(t.muted)
                  .child(String(badge)),
              ),
            );
        }),
      );
  }

  searchRow(t, search) {
    const busy = search.state === "waiting" || search.state === "looking";
    return (
      h_flex()
        .id("notes-search")
        .flex_none()
        .h(SEARCH_ROW)
        .mx(10)
        .mt(SEARCH_TOP)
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

  /** A line under the list, set in as far as the rows' own text is (the list's inset and the row's padding). */
  strip(t, text, warn = false) {
    return div()
      .px(AREA_PAD.x + ROW_PAD)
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
