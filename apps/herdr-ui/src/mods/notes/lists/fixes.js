// Fixes: the open doc suggestions, by doc. Rows are drawn by file name until the catalogue has read
// them, and a fix not known to be open is not counted. A press opens one in the floating reader and
// gives the keyboard back to the terminal; Enter opens one and keeps it in the list. The list reads
// nothing itself: `view.ctl().textOf` is the catalogue's cache.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings } from "herdr";
import { herdrHost } from "../host.js";
import { pasteActions, pasteFrom, say, targets } from "../paste.js";
import { chosenOf, fixesKept, stepFixes, toggled, visibleRows } from "./fixes.pure.js";
import {
  applyPaste,
  batchesIn,
  dismissRows,
  hiddenIn,
  leave as forget,
  targetsOfFixes,
  undoDismiss,
} from "./fixes.act.js";
import { CLAIM_LINES, DETAIL_SIZE } from "../ui.js";
import { ageText, detailText, rowFrame, scrollArea, selectMark } from "./parts.js";

const slice = (view) => view.panel.tabs.fixes;

const whereOf = (view) => {
  const shown = view.ctl().following().shown;
  return { shelf: shown?.shelf, memory: shown?.memory ?? null };
};

/** The rows the list shows: dismissed here already are gone before the store says so. */
const rowsOf = (view, shown) => {
  const kept = fixesKept({ ...view.ctl(), shown });
  return kept && visibleRows(kept.rows, hiddenIn(shown?.shelf));
};

/** The tab is left: the marks, the Undo and what was said are gone. */
export const leave = (view) => forget({ slice: slice(view), say: (said) => say(view, said) });

/** The rows Apply and Dismiss act on now. */
const actingOn = (view, rows) => targetsOfFixes(rows, slice(view).chosen, slice(view).cursor);

/** Dismisses `rows` (each with the text the list read), then says what happened. */
function dismissRowsFrom(view, cx, rows) {
  const ctx = {
    slice: slice(view),
    textOf: (note) => view.ctl().textOf(note),
    where: whereOf(view),
    say: (said) => say(view, said),
  };
  view.spawnFor(cx)(async () => {
    await dismissRows(herdrHost(), ctx, rows);
  });
}

function undo(view, cx) {
  const where = whereOf(view);
  if (!batchesIn(where.shelf).length) return;
  view.spawnFor(cx)(async () => {
    say(view, await undoDismiss(herdrHost(), where));
  });
}

/** Apply: docfix's own prompt for `rows`, pasted into the terminal chosen; nothing is written. */
function applyRowsFrom(view, cx, rows) {
  const { target, reason } = targets();
  if (!target) {
    say(view, { text: reason, warn: true });
    return;
  }
  pasteFrom(view, cx, target, () => applyPaste(rows, (note) => view.ctl().textOf(note)));
}

/** The body of the tab while Fixes is shown. */
export function draw(view, t, { shown }) {
  if (!shown) return view.hint(t, "Reading this repository's store…");
  if (shown.unsupported) return view.notice(t, shown.unsupported);
  const rows = rowsOf(view, shown);
  if (!rows) return view.hint(t, "Reading this repository's store…");
  const marked = chosenOf(rows, slice(view).chosen);
  const entries = rows.length
    ? rows.map((row) => ({
        id: row.id,
        el: line(view, t, row, slice(view).cursor === row.id, Boolean(slice(view).chosen[row.id])),
      }))
    : [view.hint(t, "No open doc fixes. An agent files one when a doc is wrong or silent.")];
  return v_flex()
    .id("notes-fixes")
    .flex_1()
    .min_h(0)
    .child(scrollArea(view, "notes-fixes-list", entries, { pad: { x: 10, top: 6, bottom: 6 } }))
    .when(batchesIn(shown.shelf).length > 0, (el) => el.child(undoBar(view, t, shown)))
    .when(marked.length > 0, (el) => el.child(bar(view, t, rows, marked)));
}

/** Undo, while the store has a dismissal to take back; what was said is the panel's notice. */
function undoBar(view, t, shown) {
  const n = batchesIn(shown.shelf).length;
  return h_flex()
    .id("notes-fixes-undo-bar")
    .flex_none()
    .px(12)
    .py(6)
    .items_center()
    .child(
      button(t, {
        id: "notes-fixes-undo",
        label: n > 1 ? `Undo (${n})` : "Undo",
        tooltip: "Puts the latest dismissal back as it was",
        run: (cx) => undo(view, cx),
      }),
    );
}

/** The bar that appears with a choice: how many, Apply into the agent named, Dismiss, and clear. */
function bar(view, t, rows, marked) {
  const apply = pasteActions(view, t, {
    id: "notes-fixes-apply",
    verb: "Apply",
    text: () => applyPaste(marked, (note) => view.ctl().textOf(note)),
    tooltip: "Pastes docfix's prompt for the chosen fixes, without pressing Enter",
  });
  return h_flex()
    .id("notes-fixes-bar")
    .flex_none()
    .gap(6)
    .px(10)
    .py(6)
    .items_center()
    .border_t(1)
    .border_color(t.border)
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(DETAIL_SIZE)
        .text_color(t.muted)
        .child(`${marked.length} chosen`),
    )
    .child(button(t, apply.main))
    .when(Boolean(apply.menu), (el) => el.child(apply.menu.element))
    .child(
      button(t, {
        id: "notes-fixes-dismiss",
        label: "Dismiss",
        tooltip: "Marks the chosen fixes dismissed; Undo puts them back",
        run: (cx) => dismissRowsFrom(view, cx, marked),
      }),
    )
    .child(
      button(t, {
        id: "notes-fixes-clear",
        label: "Clear",
        run: (cx) => {
          slice(view).chosen = {};
          cx.notify();
        },
      }),
    );
}

function button(t, a) {
  const off = Boolean(a.disabled);
  return div()
    .id(a.id)
    .flex_none()
    .h(24)
    .px(10)
    .flex()
    .items_center()
    .rounded(6)
    .text_size(12)
    .border_1()
    .border_color(t.border)
    .text_color(off ? t.dim : t.foreground)
    .when(Boolean(a.tooltip), (el) => el.tooltip(a.tooltip))
    .when(!off, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => a.run(cx)),
    )
    .child(a.label);
}

/** The keys, while the list has them: a step, Enter to read one, space to choose, a, d and u. */
export function key(view, key, cx) {
  const rows = rowsOf(view, view.ctl().following().shown) ?? [];
  const step = stepFixes(rows, slice(view).cursor, key);
  if (!step) return false;
  if (step.cursor) {
    slice(view).cursor = step.cursor;
    view.reveal(step.cursor);
  }
  if (step.open) view.float(step.open, cx, { keys: "list" });
  if (step.toggle) {
    slice(view).chosen = toggled(slice(view).chosen, step.toggle);
  }
  if (step.act === "undo") undo(view, cx);
  else if (step.act) {
    const on = actingOn(view, rows);
    if (on.length) {
      if (step.act === "apply") applyRowsFrom(view, cx, on);
      else dismissRowsFrom(view, cx, on);
    }
  }
  return true;
}

/** Escape, left and backspace clear the choice first. */
export function back(view) {
  if (!Object.keys(slice(view).chosen).length) return false;
  slice(view).chosen = {};
  return true;
}

/** What a row says under its claim: who found it and when, or what is known of a fix not read. */
function detailOf(row) {
  if (row.state === "unread") return "Reading…";
  if (row.state === "unknown")
    return ["Not read as a doc fix", row.status && `status ${row.status}`]
      .filter(Boolean)
      .join(" · ");
  return [row.by && `Found by ${row.by}`, row.repeats].filter(Boolean).join(" · ");
}

const capital = (word) => (word ? word[0].toUpperCase() + word.slice(1) : word);

function line(view, t, row, selected, chosen) {
  const note = row.note;
  const open = row.state === "open";
  const toggle = () => {
    slice(view).chosen = toggled(slice(view).chosen, row.id);
  };
  return rowFrame(t, {
    id: `notes-fix-${row.id}`,
    note,
    selected,
    px: 8,
    press: (_e, cx) => {
      slice(view).cursor = row.id;
      view.float(note, cx);
      cx.notify();
    },
  })
    .py(8)
    .items_start()
    .when(open, (el) =>
      el.child(
        selectMark(t, {
          id: `notes-fix-mark-${row.id}`,
          on: chosen,
          press: (_e, cx) => {
            toggle();
            cx.notify();
          },
        }),
      ),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(2)
        .child(
          h_flex()
            .gap(10)
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(13)
                .font_family(settings().font_family ?? "JetBrains Mono")
                .font_medium()
                .text_color(t.foreground)
                .child(row.title),
            )
            .when(Boolean(row.kind), (el) =>
              el.child(
                div()
                  .flex_none()
                  .text_size(DETAIL_SIZE)
                  .text_color(open ? t.blocked : t.muted)
                  .child(capital(row.kind)),
              ),
            )
            .child(ageText(t, note)),
        )
        .when(Boolean(row.claim), (el) =>
          el.child(
            // What Apply pastes was on screen: the row under the cursor and a chosen row draw the
            // claim whole, the others three lines.
            div()
              .when(!(selected || chosen), (d) => d.max_h(CLAIM_LINES * 17))
              .overflow_hidden()
              .whitespace_normal()
              .text_size(DETAIL_SIZE)
              .line_height("17px")
              .text_color(t.muted)
              .child(selected || chosen ? (row.full ?? row.claim) : row.claim),
          ),
        )
        .child(detailText(t, detailOf(row))),
    );
}
