// Recent: every note by date, grouped Since yesterday, Earlier in <month>, then by month, with a
// type filter over them. Rows are drawn by file name and take their titles as the catalogue's reads
// answer. A press opens a note in the floating reader and gives the keyboard back to the terminal;
// Enter opens one and keeps it in the list.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { typeLabel } from "@agents/notes/catalog.ts";
import {
  chipLines,
  chipWidth,
  CHIP_GAP,
  FILTERS,
  filtersOf,
  itemsKept,
  notesOf,
  recentOf,
} from "./recent.pure.js";
import { stepReports } from "./reports.pure.js";
import { plansKept } from "./plans.pure.js";
import { CHIP, FILTER_WIDTH, GROUP_HEAD, RECENT_ROW, ROW_GAP, TYPE_ICON } from "../ui.js";
import {
  ageText,
  detailText,
  groupHead,
  rowFrame,
  scrollArea,
  titleText,
  virtualArea,
} from "./parts.js";

const slice = (view) => view.panel.tabs.recent;

/**
 * The list's groups, worked out again only when the store, an answer of the catalogue, the filter
 * or the minute changed: 800 notes are sorted and put under their periods once, not at every frame.
 */
const groupsOf = (view, shown) => {
  const type = slice(view).type;
  const stamp = Math.floor(Date.now() / 60000);
  const ctl = view.ctl();
  // The plans' stages and the files' items are the catalogue's too: a row says less until they are
  // worked out, and the list is made again when they are (`memo` sees what was worked out).
  const plans = plansKept({ ...ctl, shown, entry: ctl.entry });
  return ctl.memo("recent", [`${shown.key}:${type}`, shown, stamp, plans], () =>
    recentOf(shown, ctl.entry, {
      type,
      plans: plans ? new Map(plans.plans.map((plan) => [plan.id, plan])) : null,
      itemsOf: (note) => itemsKept(ctl.derive, note),
    }),
  );
};

/** The body of the tab while Recent is shown. */
export function draw(view, t, { shown }) {
  if (!shown) return view.hint(t, "Reading this repository's store…");
  if (shown.unsupported) return view.notice(t, shown.unsupported);
  const groups = groupsOf(view, shown);
  if (!groups) return view.hint(t, "Reading this repository's store…");
  const type = slice(view).type;
  const items = groups.flatMap((group) => [
    {
      key: `head:${group.label}`,
      size: GROUP_HEAD,
      build: () => groupHead(t, group.label, group.rows.length).h(GROUP_HEAD),
    },
    ...group.rows.map((row) => ({
      id: row.id,
      key: row.id,
      size: RECENT_ROW,
      build: () => line(view, t, row, slice(view).cursor === row.id),
      press: (cx) => open(view, row, cx),
    })),
  ]);
  const body = items.length
    ? virtualArea(view, "notes-recent", items)
    : scrollArea(view, "notes-recent", [
        view.hint(
          t,
          type
            ? `No notes of the type ${typeLabel(type)}.`
            : "No notes yet. What an agent writes to the store shows up here.",
        ),
      ]);
  return v_flex().flex_1().min_h(0).child(filters(view, t)).child(body);
}

/** The keys, while the list has them: a step through the notes, and Enter to read one. */
export function key(view, key, cx) {
  const rows = notesOf(groupsOf(view, view.ctl().following().shown) ?? []);
  const step = stepReports(rows, slice(view).cursor, key);
  if (!step) return false;
  if (step.cursor) {
    slice(view).cursor = step.cursor;
    view.reveal(step.cursor);
  }
  if (step.open) view.float(step.open.note, cx, { keys: "list" });
  return true;
}

/** The choices: All and the types the store has, and the one chosen even if its last note is gone. */
const chips = (view) => {
  const snapshot = view.ctl().following().shown;
  const chosen = slice(view).type;
  const offered = filtersOf(snapshot);
  return !chosen || offered.some((filter) => filter.type === chosen)
    ? offered
    : [...offered, FILTERS.find((filter) => filter.type === chosen)];
};

/** The type filter: All and every type, in lines that fit the narrowest panel. */
function filters(view, t) {
  const chosen = slice(view).type;
  return v_flex()
    .id("notes-recent-filter")
    .flex_none()
    .px(10)
    .pt(8)
    .gap(CHIP_GAP)
    .children(
      chipLines(Math.max(FILTER_WIDTH, (view.panelWidth ?? 368) - 20), chips(view)).map(
        (chips, i) =>
          h_flex()
            .id(`notes-recent-filter-${i}`)
            .gap(CHIP_GAP)
            .children(
              chips.map((filter) =>
                div()
                  .id(`notes-filter-${filter.type ?? "all"}`)
                  .flex_none()
                  .h(CHIP)
                  .w(chipWidth(filter.label))
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(6)
                  .text_size(12)
                  .cursor_pointer()
                  .when(filter.type === chosen, (el) => el.bg(t.selected).text_color(t.foreground))
                  .when(filter.type !== chosen, (el) => el.text_color(t.muted))
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .on_click((_e, cx) => {
                    slice(view).type = filter.type;
                    slice(view).cursor = null;
                    view.takeKeys();
                    cx.notify();
                  })
                  .child(filter.label),
              ),
            ),
      ),
    );
}

/** A press on a row: the cursor goes to it and it opens. */
function open(view, row, cx) {
  slice(view).cursor = row.id;
  view.float(row.note, cx);
  cx.notify();
}

function line(view, t, { id, note, entry, detail }, selected) {
  return rowFrame(t, {
    id: `notes-recent-${id}`,
    note,
    selected,
    height: RECENT_ROW,
  })
    .child(svg(TYPE_ICON(entry.type)).size(16).flex_none().text_color(t.muted))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(h_flex().gap(ROW_GAP).child(titleText(t, entry.title)).child(ageText(t, note)))
        .child(detailText(t, detail)),
    );
}
