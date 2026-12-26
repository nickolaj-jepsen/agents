// The search's answer, drawn over whichever tab is chosen: the notes of every kind that hold the
// words, grouped by kind in the catalogue's order, each row the note's title as its own list shows
// it, the line that matched with the words marked, and where the note is. Only the rows in view are
// built. The tab underneath keeps its folds, its selection and its scroll position: this list has
// handles of its own.
import { div, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import type { ReadableTheme } from "../colors.pure.ts";
import type { SearchState } from "../present.ts";
import { marks } from "../reader-state.ts";
import type { CatalogEntry, Note, Snapshot } from "../work.ts";
import {
  groupsOfHits,
  needleOf,
  rowsOfGroups,
  sayOf,
  stepRow,
  type MatchRange,
  type SearchHitGroup,
  type SearchHitRow,
  type SearchJob,
} from "./search.pure.ts";
import { GROUP_HEAD, SEARCH_ROW_LINE, SEARCH_ROW_PLAIN } from "../ui.ts";
import {
  ageText,
  detailText,
  groupHead,
  rowFrame,
  titleText,
  virtualArea,
  type ListView,
  type VirtualItem,
  type VirtualView,
} from "./parts.ts";

/** The line that matched, the words marked: a run of text cut at each range. */
function marked(t: ReadableTheme, text: string, ranges: readonly MatchRange[]): Element {
  const parts: { text: string; on: boolean }[] = [];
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
            el.text_color(t.foreground).font_semibold().bg(`${t.foreground}33`).rounded(2),
          )
          .child(part.text),
      ),
    );
}

/** The groups the answer holds, worked out again only when it grew or the catalogue answered. */
const groupsOf = (
  view: ListView,
  shown: Snapshot,
  job: SearchJob<Note, string>,
): SearchHitGroup<Note>[] | undefined =>
  view.ctl().memo("search", [`${shown.key}:${job.query}`, job, job.stamp], () => groupsOfHits(job));

/** The rows in the order they are drawn, for the keys. */
export const rowsOf = (view: ListView): SearchHitRow<Note>[] => {
  const { shown } = view.ctl().following();
  const job = view.panel.hits;
  return shown && job ? rowsOfGroups(groupsOf(view, shown, job) ?? []) : [];
};

export interface SearchDrawContext {
  shown: Snapshot | null;
  search: SearchState<SearchJob<Note, string>>;
}

/** The body while a search is drawn. */
export function draw(
  view: ListView,
  t: ReadableTheme,
  { shown, search }: SearchDrawContext,
): Element {
  const job = view.panel.hits;
  if (search.state === "waiting" || (search.state === "looking" && !search.found))
    return view.hint(t, `Searching for “${search.query}”…`);
  if (search.state === "none") {
    const said = job ? sayOf(job) : "";
    return v_flex()
      .px(10)
      .child(view.notice(t, `No note matches “${search.query}”`))
      .child(view.hint(t, said || "Search looks at the titles, names and words of every note."));
  }
  if (!job || !shown) return view.hint(t, `Searching for “${search.query}”…`);
  const groups = groupsOf(view, shown, job);
  if (!groups) return view.hint(t, `Searching for “${search.query}”…`);
  const ctl = view.ctl();
  const cursor = view.panel.cursor;
  const items: VirtualItem[] = groups.flatMap((group) => [
    {
      key: `head:${group.type}`,
      size: GROUP_HEAD,
      build: () => groupHead(t, group.label, group.rows.length).h(GROUP_HEAD),
    },
    ...group.rows.map((row): VirtualItem => {
      const size = row.hit.snippet ? SEARCH_ROW_LINE : SEARCH_ROW_PLAIN;
      return {
        id: row.id,
        key: row.id,
        size,
        build: () => line(t, row, size, cursor === row.id, ctl.entry(row.note)),
        press: (cx) => open(view, search.query, row, cx, "terminal"),
      };
    }),
  ]);
  const frame: VirtualView = {
    rowAt: view.rowAt,
    vscroll: view.searchScroll,
    revealing: null,
    rowsHeal: view.rowsHeal,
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

function line(
  t: ReadableTheme,
  row: SearchHitRow<Note>,
  size: number,
  selected: boolean,
  entry: CatalogEntry,
): Element {
  const detail = entry.lead && !row.hit.snippet ? entry.lead : row.hit.path;
  return rowFrame(t, {
    id: `notes-search-${row.id}`,
    note: row.note,
    selected,
    height: size,
    column: true,
  })
    .child(h_flex().gap(10).child(titleText(t, entry.title)).child(ageText(t, row.note)))
    .when(Boolean(row.hit.snippet), (el) =>
      row.hit.snippet ? el.child(marked(t, row.hit.snippet, row.hit.ranges)) : el,
    )
    .child(detailText(t, detail));
}

/** Opens a result in the reader, at the section that holds the words, and marks them there. */
export function open(
  view: ListView,
  query: string,
  row: SearchHitRow<Note>,
  cx: Context,
  keys: "terminal" | "list",
): void {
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
export function key(view: ListView, key: string, cx: Context): boolean {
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
