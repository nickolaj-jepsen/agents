// The search's answer, drawn over whichever tab is chosen: the notes of every kind that hold the
// words, grouped by kind in the catalogue's order, each row the note's title as its own list shows
// it, the line that matched with the words marked, and where the note is. Only the rows in view are
// built. The tab underneath keeps its folds, its selection and its scroll position: this list has
// handles of its own.
import { div } from "gpui-kit";
import { h_flex, v_flex, VirtualListScrollHandle } from "gpui-base";
import { groupsOfHits, needleOf, rowsOfGroups, sayOf, stepRow } from "./search.pure.js";
import { GROUP_HEAD, SEARCH_ROW_LINE, SEARCH_ROW_PLAIN } from "../ui.js";
import { marks } from "../reader-state.js";
import { ageText, detailText, groupHead, rowFrame, titleText, virtualArea } from "./parts.js";

/** The line that matched, the words marked: a run of text cut at each range. */
function marked(t, text, ranges) {
  const parts = [];
  let at = 0;
  for (const range of ranges) {
    if (range.start > at) parts.push({ text: text.slice(at, range.start), on: false });
    parts.push({ text: text.slice(range.start, range.end), on: true });
    at = range.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), on: false });
  return h_flex()
    .min_w(0)
    .overflow_hidden()
    .text_size(12)
    .text_color(t.muted)
    .children(
      parts.map((part) =>
        div()
          .flex_none()
          .whitespace_nowrap()
          .when(part.on, (el) =>
            el
              .text_color(t.foreground)
              .font_semibold()
              .bg(t.accent + "55")
              .rounded(2),
          )
          .child(part.text),
      ),
    );
}

/** The groups the answer holds, worked out again only when it grew or the catalogue answered. */
const groupsOf = (view, shown, job) =>
  view.ctl().memo("search", [`${shown.key}:${job.query}`, job, job.stamp], () => groupsOfHits(job));

/** The rows in the order they are drawn, for the keys. */
export const rowsOf = (view) => {
  const { shown } = view.ctl().following();
  const job = view.panel.hits;
  return shown && job ? rowsOfGroups(groupsOf(view, shown, job)) : [];
};

/** The body while a search is drawn. */
export function draw(view, t, { shown, search }) {
  const job = view.panel.hits;
  if (search.state === "waiting" || (search.state === "looking" && !search.found))
    return view.hint(t, `Searching for “${search.query}”…`);
  if (search.state === "none") {
    const said = sayOf(job);
    return v_flex()
      .px(10)
      .child(view.notice(t, `No note matches “${search.query}”`))
      .child(view.hint(t, said || "Search looks at the titles, names and words of every note."));
  }
  if (!job || !shown) return view.hint(t, `Searching for “${search.query}”…`);
  const groups = groupsOf(view, shown, job);
  const ctl = view.ctl();
  const cursor = view.panel.cursor;
  const items = groups.flatMap((group) => [
    {
      key: `head:${group.type}`,
      size: GROUP_HEAD,
      build: () => groupHead(t, group.label, group.rows.length).h(GROUP_HEAD),
    },
    ...group.rows.map((row) => {
      const size = row.hit.snippet ? SEARCH_ROW_LINE : SEARCH_ROW_PLAIN;
      return {
        id: row.id,
        key: row.id,
        size,
        build: () => line(view, t, row, size, cursor === row.id, ctl.entry(row.note)),
        press: (cx) => open(view, search.query, row, cx, "terminal"),
      };
    }),
  ]);
  // A search's own handle: the chosen tab's scroll position is not touched by it.
  view.searchScroll ??= VirtualListScrollHandle.new();
  const frame = {
    rowAt: view.rowAt,
    vscroll: view.searchScroll,
    revealing: null,
  };
  const area = virtualArea(frame, "notes-search-results", items);
  view.revealing = frame.revealing;
  const said = sayOf(job);
  return v_flex()
    .flex_1()
    .min_h(0)
    .when(Boolean(said), (el) =>
      el.child(
        div()
          .flex_none()
          .px(10)
          .pt(6)
          .text_size(11.5)
          .text_color(t.dim)
          .whitespace_normal()
          .child(said),
      ),
    )
    .child(area);
}

function line(view, t, row, size, selected, entry) {
  const detail = entry.lead && !row.hit.snippet ? entry.lead : row.hit.path;
  return rowFrame(t, {
    id: `notes-search-${row.id}`,
    note: row.note,
    selected,
    height: size,
    column: true,
  })
    .child(h_flex().gap(10).child(titleText(t, entry.title)).child(ageText(t, row.note)))
    .when(Boolean(row.hit.snippet), (el) => el.child(marked(t, row.hit.snippet, row.hit.ranges)))
    .child(detailText(t, detail));
}

/** Opens a result in the reader, at the section that holds the words, and marks them there. */
export function open(view, query, row, cx, keys) {
  view.panel.cursor = row.id;
  view.float(row.note, cx, { keys });
  // After `float`, which clears what an earlier search marked.
  marks.file = row.note.file;
  marks.needle = needleOf(query);
  marks.scrolled = false;
  cx.notify();
}

/**
 * The keys while a search is drawn: arrows (or j and k) step through the results, Enter opens the
 * one the cursor is on, or the first. The field keeps its text.
 */
export function key(view, key, cx) {
  const rows = rowsOf(view);
  if (key === "enter") {
    const row = rows.find((r) => r.id === view.panel.cursor) ?? rows[0];
    if (!row) return false;
    open(view, view.panel.query, row, cx, "list");
    return true;
  }
  const next = stepRow(rows, view.panel.cursor, key);
  if (!next) return false;
  view.panel.cursor = next;
  view.reveal(next);
  return true;
}
