// Ideas: the files under ideas/ and findings/, a row to an item. A file is a group (its name, without
// the parenthesis); each numbered item is a row with its size at the right and, when it records a
// status, the words as written. Two views: items with no decision, and decided ones. A file without
// numbered items (or not read yet) is one plain row, opened as Markdown. The list reads nothing
// itself: `view.ctl().textOf` is the catalogue's cache. Pick and Reject write one `Status:` line of
// an item (`ideas.act.ts`, through the guarded write); space chooses, p picks, r rejects, u undoes.
import { div, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import type { ReadableTheme } from "../colors.pure.ts";
import type { Note, Snapshot } from "../work.ts";
import {
  chosenIdeas,
  heldMarks,
  isMarked,
  toggledIdea,
  cursorAfter,
  ideaLayout,
  ideasOf,
  stepIdeas,
  targetsOfIdeas,
  type IdeaDecisionVerb,
  type IdeaItemRow,
  type IdeaLayout,
  type IdeaRow,
  type IdeasResult,
  type IdeaView,
  type Marks,
} from "./ideas.pure.ts";
import {
  asked,
  batchesIn,
  choose,
  confirmAsk,
  decideRows,
  exclusive,
  leaveBatches,
  liveAsk,
  overOf,
  running,
  undoDecided,
  versionOf,
  without,
  type IdeaActNote,
  type LiveAsk,
} from "./ideas.act.ts";
import { undoWords, type Where, type Written } from "./acts.ts";
import { herdrHost } from "../host.ts";
import { say } from "../paste.ts";
import {
  CHIP,
  DETAIL_SIZE,
  GROUP_HEAD,
  IDEA_APART,
  IDEA_LINE,
  IDEA_PAD,
  IDEA_SIZE,
  TITLE_SIZE,
} from "../ui.ts";
import {
  ageText,
  barButton,
  detailText,
  groupHead,
  rowFrame,
  scrollArea,
  selectMark,
  titleText,
  virtualArea,
  withoutStore,
  type ListDrawContext,
  type ListView,
  type VirtualItem,
} from "./parts.ts";

interface IdeasTabSlice {
  cursor: string | null;
  show: IdeaView;
  chosen: Marks;
}

const slice = (view: ListView): IdeasTabSlice => view.panel.tabs.ideas as unknown as IdeasTabSlice;

const whereOf = (view: ListView): Where => {
  const shown = view.ctl().following().shown;
  return { shelf: shown?.shelf, memory: shown?.memory ?? null };
};

const listOf = (view: ListView, shown: Snapshot | null): IdeasResult<Note> | undefined =>
  shown
    ? view.ctl().memo("ideas", [`${shown.key}:${slice(view).show}`, shown, versionOf()], () =>
        ideasOf(
          shown,
          (note) => view.ctl().textOf(note),
          (note) => view.ctl().entry(note),
          slice(view).show,
          view.ctl().derive,
          (note, cached) => overOf(shown.shelf, note, cached),
        ),
      )
    : undefined;

/** The tab is left: the marks, the question, the Undo and what was said are gone. */
export function leave(view: ListView): void {
  slice(view).chosen = {};
  asked.now = null;
  leaveBatches();
  say(view, null);
}

/** Drops the marks that no longer hold in `list`; the list itself. */
function holding(
  view: ListView,
  list: IdeasResult<Note> | undefined,
): IdeasResult<Note> | undefined {
  if (!list) return list;
  const held = heldMarks(list, slice(view).chosen);
  if (held !== slice(view).chosen) slice(view).chosen = held;
  return list;
}

const targetsOf = (view: ListView): IdeaItemRow<Note>[] => {
  const list = holding(view, listOf(view, view.ctl().following().shown));
  return list ? targetsOfIdeas(list.rows, slice(view).chosen, slice(view).cursor) : [];
};

const shelfOf = (view: ListView): string | null => whereOf(view).shelf ?? null;

/** Pick or Reject for the rows chosen, or the one under the cursor; a status that says something is asked about first. */
function decide(
  view: ListView,
  cx: Context,
  verb: IdeaDecisionVerb,
  rows: readonly IdeaItemRow<Note>[] = targetsOf(view),
  confirmed = false,
): void {
  if (!rows.length || running.now) return;
  if (!confirmed && choose("list", shelfOf(view), rows, verb) === "ask") {
    say(view, null);
    cx.notify();
    return;
  }
  const before = listOf(view, view.ctl().following().shown)?.rows ?? [];
  view.spawnFor(cx)(async () => {
    await exclusive(async () => {
      const said = await decideRows(herdrHost(), whereOf(view), rows, verb);
      slice(view).chosen = without(slice(view).chosen, said.done);
      const after = listOf(view, view.ctl().following().shown)?.rows ?? [];
      slice(view).cursor = cursorAfter(before, after, slice(view).cursor);
      say(view, { text: said.text, warn: said.warn });
    });
  });
}

/** Yes to the question: the rows it names, if the list still draws them as they were. */
function confirm(view: ListView, cx: Context): void {
  const list = listOf(view, view.ctl().following().shown);
  if (!list) return void cx.notify();
  const itemRows = list.rows.filter((row): row is IdeaItemRow<Note> => row.state === "item");
  const yes = confirmAsk("list", shelfOf(view), itemRows);
  if (!yes) return void cx.notify();
  if (yes.again) return void cx.notify();
  decide(view, cx, yes.verb, yes.rows, true);
}

function undo(view: ListView, cx: Context): void {
  const where = whereOf(view);
  if (!batchesIn(where.shelf).length || running.now) return;
  asked.now = null;
  view.spawnFor(cx)(async () => {
    await exclusive(async () => say(view, await undoDecided(herdrHost(), where)));
  });
}

/** The body of the tab while Ideas is shown. */
export function draw(view: ListView, t: ReadableTheme, { shown }: ListDrawContext): Element {
  const without = withoutStore(view, t, shown);
  if (without || !shown) return without ?? view.hint(t, "Reading this repository's store…");
  const list = listOf(view, shown);
  if (!list) return view.hint(t, "Reading this repository's store…");
  holding(view, list);
  // Only the rows in view are built: 12 files of findings are hundreds of rows.
  const width = view.panelWidth ?? 368;
  const items: VirtualItem[] = list.groups.flatMap((group) => [
    ...(group.items
      ? [
          {
            key: `head:${group.note.id}`,
            size: GROUP_HEAD,
            build: () =>
              groupHead(t, group.title, group.rows.length, { strong: true }).h(GROUP_HEAD),
          },
        ]
      : []),
    ...group.rows.map((row): VirtualItem => {
      const layout = ideaLayout(row, width);
      return {
        id: row.id,
        key: row.id,
        size: layout.size,
        build: () =>
          line(t, row, layout, slice(view).cursor === row.id, isMarked(slice(view).chosen, row)),
        mark:
          row.state === "item"
            ? (cx) => {
                slice(view).cursor = row.id;
                toggle(view, row);
                view.takeKeys();
                cx.notify();
              }
            : undefined,
        press: (cx) => {
          slice(view).cursor = row.id;
          view.float(row.note, cx);
          cx.notify();
        },
      };
    }),
  ]);
  const body = items.length
    ? virtualArea(view, "notes-ideas", items)
    : scrollArea(view, "notes-ideas", [
        view.hint(
          t,
          slice(view).show === "decided"
            ? "No item records a decision yet."
            : "Nothing waits for a decision. An agent files ideas and findings under ideas/ and findings/.",
        ),
      ]);
  return v_flex()
    .flex_1()
    .min_h(0)
    .child(switcher(view, t, list))
    .child(body)
    .when(
      batchesIn(shown.shelf).length > 0 ||
        chosenIdeas(list.rows, slice(view).chosen).length > 0 ||
        Boolean(liveAsk("list", shelfOf(view), list.rows)),
      (el) => el.child(bar(view, t, list, shown)),
    );
}

/** The bar: how many are chosen or the question, Pick, Reject, Clear, and Undo while there is one. */
function bar(view: ListView, t: ReadableTheme, list: IdeasResult<Note>, shown: Snapshot): Element {
  const marked = chosenIdeas(list.rows, slice(view).chosen);
  const latest = batchesIn(shown.shelf).at(-1);
  const ask = liveAsk("list", shelfOf(view), list.rows);
  const target = targetsOf(view);
  // The question has a line of its own, so "Replace it?" is whole at the panel's narrowest.
  return v_flex()
    .id("notes-ideas-bar")
    .flex_none()
    .gap(6)
    .px(10)
    .py(6)
    .border_t(1)
    .border_color(t.border)
    .when(Boolean(ask), (el) =>
      el.child(
        div()
          .whitespace_normal()
          .text_size(DETAIL_SIZE)
          .text_color(t.foreground)
          .child(ask?.text ?? ""),
      ),
    )
    .child(buttons(view, t, { marked, latest, ask, target }));
}

interface BarButtonsState {
  marked: readonly IdeaItemRow<Note>[];
  latest: Written<IdeaActNote>[] | undefined;
  ask: LiveAsk<IdeaRow<Note>> | null;
  target: readonly IdeaItemRow<Note>[];
}

function buttons(
  view: ListView,
  t: ReadableTheme,
  { marked, latest, ask, target }: BarButtonsState,
): Element {
  return h_flex()
    .gap(6)
    .items_center()
    .when(!ask, (el) =>
      el.child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(DETAIL_SIZE)
          .text_color(t.muted)
          .child(marked.length ? `${marked.length} chosen` : ""),
      ),
    )
    .when(Boolean(ask), (el) =>
      el
        .child(
          barButton(t, {
            id: "notes-ideas-replace",
            label: "Replace",
            tooltip: "Writes the new status over what the item says",
            run: (cx) => confirm(view, cx),
          }),
        )
        .child(
          barButton(t, {
            id: "notes-ideas-keep",
            label: "Keep",
            run: (cx) => {
              asked.now = null;
              cx.notify();
            },
          }),
        ),
    )
    .when(!ask, (el) =>
      el
        .child(
          barButton(t, {
            id: "notes-ideas-pick",
            label: "Pick",
            disabled: !target.length,
            tooltip: "Writes Status: picked and today's date in the item",
            run: (cx) => decide(view, cx, "pick"),
          }),
        )
        .child(
          barButton(t, {
            id: "notes-ideas-reject",
            label: "Reject",
            disabled: !target.length,
            tooltip: "Writes Status: rejected and today's date in the item",
            run: (cx) => decide(view, cx, "reject"),
          }),
        )
        .when(marked.length > 0, (e) =>
          e.child(
            barButton(t, {
              id: "notes-ideas-clear",
              label: "Clear",
              run: (cx) => {
                slice(view).chosen = {};
                cx.notify();
              },
            }),
          ),
        )
        .when(Boolean(latest), (e) =>
          latest
            ? e.child(
                barButton(t, {
                  id: "notes-ideas-undo",
                  ...undoWords(latest, "item"),
                  run: (cx) => undo(view, cx),
                }),
              )
            : e,
        ),
    );
}

/** Escape, left and backspace drop the question, then the choice. */
export function back(view: ListView): boolean {
  if (asked.now) {
    asked.now = null;
    return true;
  }
  if (!Object.keys(slice(view).chosen).length) return false;
  slice(view).chosen = {};
  return true;
}

/** Chooses the row, or lets it go: space, or a press on its mark. */
function toggle(view: ListView, row: { id: string; title: string }): void {
  slice(view).chosen = toggledIdea(slice(view).chosen, row);
  asked.now = null;
}

/** The keys, while the list has them: a step through the rows, and Enter to read the file of one. */
export function key(view: ListView, key: string, cx: Context): boolean {
  const list = listOf(view, view.ctl().following().shown);
  if (!list) return false;
  holding(view, list);
  const step = stepIdeas(list.rows, slice(view).cursor, key);
  if (!step) return false;
  if (step.cursor) {
    slice(view).cursor = step.cursor;
    asked.now = null;
    view.reveal(step.cursor);
  }
  if (step.open) view.float(step.open, cx, { keys: "list" });
  if (step.toggle) {
    const row = list.rows.find((candidate) => candidate.id === step.toggle);
    if (row) toggle(view, row);
  }
  if (step.act === "undo") undo(view, cx);
  else if (step.act === "yes") confirm(view, cx);
  else if (step.act) decide(view, cx, step.act);
  return true;
}

/** No decision / Decided, each with its count, above the rows. */
function switcher(view: ListView, t: ReadableTheme, list: IdeasResult<Note>): Element {
  const chips: readonly { show: IdeaView; label: string; count: number }[] = [
    { show: "open", label: "No decision", count: list.undecided },
    { show: "decided", label: "Decided", count: list.decided },
  ];
  return h_flex()
    .id("notes-ideas-switch")
    .flex_none()
    .px(10)
    .pt(8)
    .pb(2)
    .gap(6)
    .children(
      chips.map((chip) =>
        div()
          .id(`notes-ideas-show-${chip.show}`)
          .flex_none()
          .h(CHIP)
          .px(8)
          .flex()
          .items_center()
          .rounded(6)
          .text_size(DETAIL_SIZE)
          .cursor_pointer()
          .when(chip.show === slice(view).show, (el) => el.bg(t.selected).text_color(t.foreground))
          .when(chip.show !== slice(view).show, (el) => el.text_color(t.muted))
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => {
            slice(view).show = chip.show;
            slice(view).cursor = null;
            slice(view).chosen = {};
            asked.now = null;
            view.takeKeys();
            cx.notify();
          })
          .child(`${chip.label} ${chip.count}`),
      ),
    );
}

/** What goes at a row's left: the selection mark of an item, drawn only (a press on it is the item's `mark`); a plain file has none. */
const lead = (t: ReadableTheme, row: IdeaRow<Note>, chosen: boolean): Element[] =>
  row.state === "item" ? [selectMark(t, { id: `notes-idea-mark-${row.id}`, on: chosen })] : [];

/**
 * An item's row, or a plain file's. The title has the lines `ideaLayout` counted (a box of that
 * height, so a title of two lines neither overlaps the next row nor leaves a hole), and a plain
 * file has a gap above it to stand apart from the group before.
 */
function line(
  t: ReadableTheme,
  row: IdeaRow<Note>,
  layout: IdeaLayout,
  selected: boolean,
  chosen: boolean,
): Element {
  const item = row.state === "item";
  const height = layout.size - (item ? 0 : IDEA_APART);
  const frame = rowFrame(t, {
    id: `notes-idea-${row.id}`,
    note: row.note,
    selected,
    height,
  });
  const body = v_flex()
    .flex_1()
    .min_w(0)
    .gap(1)
    .child(
      item
        ? div()
            .h(layout.lines * IDEA_LINE)
            .overflow_hidden()
            .whitespace_normal()
            .text_size(TITLE_SIZE)
            .line_height(`${IDEA_LINE}px`)
            .font_medium()
            .text_color(t.foreground)
            .child(layout.title)
        : titleText(t, row.title),
    )
    .when(item && Boolean(row.word), (el) => (row.word ? el.child(detailText(t, row.word)) : el))
    .when(row.state === "unread", (el) => el.child(detailText(t, "Reading…")));
  const el = frame
    .children(lead(t, row, chosen))
    .child(body)
    .when(item, (e) =>
      e.child(
        div()
          .flex_none()
          .w(IDEA_SIZE)
          .flex()
          .justify_end()
          .text_size(DETAIL_SIZE)
          .text_color(/^(Medium|Large)$/.test(row.size ?? "") ? t.foreground : t.dim)
          .child(row.size ?? ""),
      ),
    )
    .when(!item, (e) => e.child(ageText(t, row.note)));
  return item ? el.py(IDEA_PAD) : div().h(layout.size).pt(IDEA_APART).child(el);
}
