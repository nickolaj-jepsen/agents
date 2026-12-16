// Ideas: the files under ideas/ and findings/, a row to an item. A file is a group (its name, without
// the parenthesis); each numbered item is a row with its size at the right and, when it records a
// status, the words as written. Two views: items with no decision, and decided ones. A file without
// numbered items (or not read yet) is one plain row, opened as Markdown. The list reads nothing
// itself: `view.ctl().textOf` is the catalogue's cache. Nothing here writes to a note.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { ideasOf, stepIdeas } from "./ideas.pure.js";
import { CHIP, DETAIL_SIZE, GROUP_HEAD, IDEA_ROW, IDEA_ROW_PLAIN } from "../ui.js";
import {
  ageText,
  detailText,
  groupHead,
  rowFrame,
  scrollArea,
  titleText,
  virtualArea,
} from "./parts.js";

const slice = (view) => view.panel.tabs.ideas;

const listOf = (view, shown) =>
  view.ctl().memo("ideas", [`${shown.key}:${slice(view).show}`, shown], () =>
    ideasOf(
      shown,
      (note) => view.ctl().textOf(note),
      (note) => view.ctl().entry(note),
      slice(view).show,
      view.ctl().derive,
    ),
  );

/** The body of the tab while Ideas is shown. */
export function draw(view, t, { shown }) {
  if (!shown) return view.hint(t, "Reading this repository's store…");
  if (shown.unsupported) return view.notice(t, shown.unsupported);
  const list = listOf(view, shown);
  if (!list) return view.hint(t, "Reading this repository's store…");
  // Only the rows in view are built: 12 files of findings are hundreds of rows.
  const items = list.groups.flatMap((group) => [
    ...(group.items
      ? [
          {
            key: `head:${group.note.id}`,
            size: GROUP_HEAD,
            build: () => groupHead(t, group.title, group.rows.length).h(GROUP_HEAD),
          },
        ]
      : []),
    ...group.rows.map((row) => ({
      id: row.id,
      key: row.id,
      size: heightOf(row),
      build: () => line(view, t, row, slice(view).cursor === row.id),
      press: (cx) => {
        slice(view).cursor = row.id;
        view.float(row.note, cx);
        cx.notify();
      },
    })),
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
    .child(body);
}

/** The keys, while the list has them: a step through the rows, and Enter to read the file of one. */
export function key(view, key, cx) {
  const list = listOf(view, view.ctl().following().shown);
  if (!list) return false;
  const step = stepIdeas(list.rows, slice(view).cursor, key);
  if (!step) return false;
  if (step.cursor) {
    slice(view).cursor = step.cursor;
    view.reveal(step.cursor);
  }
  if (step.open) view.float(step.open, cx, { keys: "list" });
  return true;
}

/** No decision / Decided, each with its count, above the rows. */
function switcher(view, t, list) {
  const chips = [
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
            view.takeKeys();
            cx.notify();
          })
          .child(`${chip.label} ${chip.count}`),
      ),
    );
}

/**
 * What goes at a row's left: nothing yet. Item 11 puts a selection mark here, so the row's body
 * stays in its own column and this is the one place that changes.
 */
const lead = () => [];

/** A row's height: two lines with a status word or while unread, else one. */
const heightOf = (row) =>
  (row.state === "item" && row.word) || row.state === "unread" ? IDEA_ROW : IDEA_ROW_PLAIN;

/** An item's row, or a plain file's. */
function line(view, t, row, selected) {
  const item = row.state === "item";
  const frame = rowFrame(t, {
    id: `notes-idea-${row.id}`,
    note: row.note,
    selected,
    height: heightOf(row),
  });
  const body = v_flex()
    .flex_1()
    .min_w(0)
    .gap(1)
    .child(titleText(t, row.title))
    .when(item && Boolean(row.word), (el) => el.child(detailText(t, row.word)))
    .when(row.state === "unread", (el) => el.child(detailText(t, "Reading…")));
  return frame
    .children(lead(row))
    .child(body)
    .when(item && row.size !== undefined, (el) =>
      el.child(
        div()
          .flex_none()
          .text_size(DETAIL_SIZE)
          .text_color(/^(Medium|Large)$/.test(row.size) ? t.foreground : t.dim)
          .child(row.size),
      ),
    )
    .when(!item, (el) => el.child(ageText(t, row.note)));
}
