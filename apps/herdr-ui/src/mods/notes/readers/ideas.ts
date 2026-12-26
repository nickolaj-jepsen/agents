// The reader's view of an idea or finding file: each numbered item with its size, the status it
// records and its fields, and the words around them as Markdown. A file without numbered items is
// read as Markdown, as it is. Drawn a section a view, as the Markdown reader does, so that the
// contents panel can jump to an item.
import { div, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { clean } from "@agents/notes/clean.ts";
import type { ReadableTheme } from "../colors.pure.ts";
import type { Said, Spawn } from "../controller.ts";
import { herdrHost } from "../host.ts";
import { undoWords } from "../lists/acts.ts";
import {
  asked,
  batchesIn,
  choose,
  confirmAsk,
  decideRows,
  exclusive,
  liveAsk,
  running,
  undoDecided,
} from "../lists/ideas.act.ts";
import {
  decisionOf,
  itemsOf,
  keepOf,
  restOf,
  sameItem,
  sizeOf,
  type IdeaDecisionVerb,
  type Item,
  type ItemField,
} from "../lists/ideas.pure.ts";
import { barButton } from "../lists/parts.ts";
import { say } from "../paste.ts";
import type { SaidView } from "../paste.pure.ts";
import type { ReaderNote } from "../reader-state.ts";
import { outlineOf } from "./contents.ts";
import * as markdown from "./markdown.ts";
import type { MarkdownView, ReaderActionButton, Reading } from "./markdown.ts";
import { perText } from "./outline.pure.ts";

export const shown = true;

/** What the reader's header calls this kind of note (a finding file is named by `labelOf`). */
export const label = "Ideas";

/** One child per section, so the contents panel lists the headings and jumps to them. */
export const headed = true;

export interface IdeasReaderView extends MarkdownView, SaidView<Said> {
  spawnFor: (cx: Context) => Spawn;
}

interface ReaderIdeaRow {
  id: string;
  note: ReaderNote;
  index: number;
  number: number;
  title: string;
  item: Item;
  text: string;
  word: string | null;
}

/** What `draw` works out of a text, worked out before it is drawn. */
export function prepare(drawn: string, raw?: string): void {
  // The file's own text, which a write is made against, is worked out here too.
  if (typeof raw === "string") perText(raw, "ideas.raw", (r) => itemsOf(r).items);
  const text = perText(drawn, "ideas.clean", clean);
  perText(text, "ideas.items", (safe) => itemsOf(safe).items);
  outlineOf(text);
}

const whereOf = (
  reading: Reading,
): { shelf: string | null | undefined; memory: string | null } => ({
  shelf: reading.where?.shelf,
  memory: reading.where?.memory ?? null,
});

/** The items of the file's own text, which a write is made against (the drawn text is cleaned). */
const rawItems = (reading: Reading): { raw: string; items: Item[] } | null =>
  reading.body && "raw" in reading.body && typeof reading.body.raw === "string"
    ? {
        raw: reading.body.raw,
        items: perText(reading.body.raw, "ideas.raw", (r) => itemsOf(r).items),
      }
    : null;

/** Undo, while the store's latest decision touched this file. */
export function actions(
  view: IdeasReaderView,
  _t: ReadableTheme,
  reading: Reading,
): ReaderActionButton[] {
  const latest = batchesIn(reading.where?.shelf).at(-1);
  if (!latest?.some((d) => d.note.id === reading.note.id)) return [];
  return [
    {
      id: "notes-idea-undo",
      ...undoWords(latest, "item"),
      run: (cx) => undoFrom(view, cx, reading),
    },
  ];
}

function undoFrom(view: IdeasReaderView, cx: Context, reading: Reading): void {
  if (running.now) return;
  asked.now = null;
  view.spawnFor(cx)(async () => {
    await exclusive(async () => {
      say(view, await undoDecided(herdrHost(), whereOf(reading)));
    });
  });
}

/** Pick or Reject one item, asking first when its status says something; Replace is `confirmed`. */
function decideItem(
  view: IdeasReaderView,
  cx: Context,
  reading: Reading,
  row: ReaderIdeaRow,
  verb: IdeaDecisionVerb,
  confirmed: boolean,
): void {
  if (running.now) return;
  let rows = [row];
  if (confirmed) {
    const yes = confirmAsk("reader", whereOf(reading).shelf ?? null, rows);
    if (!yes || ("again" in yes && yes.again)) {
      cx.notify();
      return;
    }
    rows = yes.rows;
  } else if (choose("reader", whereOf(reading).shelf ?? null, rows, verb) === "ask") {
    cx.notify();
    return;
  }
  view.spawnFor(cx)(async () => {
    await exclusive(async () => {
      const said = await decideRows(herdrHost(), whereOf(reading), rows, verb);
      say(view, { text: said.text, warn: said.warn });
    });
  });
}

/** Pick and Reject at one item, or its question, which has a line of its own. */
function decisionBar(
  view: IdeasReaderView,
  t: ReadableTheme,
  reading: Reading,
  row: ReaderIdeaRow,
): Element {
  const ask = liveAsk("reader", whereOf(reading).shelf ?? null, [row]);
  const button = (id: string, textLabel: string, run: (cx: Context) => void): Element =>
    barButton(t, { id: `notes-idea-${id}-${row.index}`, label: textLabel, run });
  return v_flex()
    .id(`notes-idea-decide-${row.index}`)
    .gap(6)
    .mt(6)
    .when(Boolean(ask), (el) =>
      ask
        ? el.child(div().whitespace_normal().text_size(12).text_color(t.foreground).child(ask.text))
        : el,
    )
    .child(
      h_flex()
        .gap(6)
        .items_center()
        .when(Boolean(ask), (el) =>
          ask
            ? el
                .child(
                  button("replace", "Replace", (cx) =>
                    decideItem(view, cx, reading, row, ask.verb, true),
                  ),
                )
                .child(
                  button("keep", "Keep", (cx) => {
                    asked.now = null;
                    cx.notify();
                  }),
                )
            : el,
        )
        .when(!ask, (el) =>
          el
            .child(
              button("pick", "Pick", (cx) => decideItem(view, cx, reading, row, "pick", false)),
            )
            .child(
              button("reject", "Reject", (cx) =>
                decideItem(view, cx, reading, row, "reject", false),
              ),
            ),
        ),
    );
}

/** The reader's body. */
export function draw(
  view: IdeasReaderView,
  t: ReadableTheme,
  reading: Reading,
): Element | Element[] {
  // The outline's offsets are in the cleaned text, whose line ends are `\n`: the items' must be too.
  const text =
    reading.body && "text" in reading.body
      ? perText(reading.body.text, "ideas.clean", clean)
      : null;
  const items = text ? perText(text, "ideas.items", (safe) => itemsOf(safe).items) : [];
  if (!text || !items.length) return markdown.draw(view, t, reading);
  const byOffset = new Map(items.map((item) => [item.from, item]));
  const own = rawItems(reading);
  const rowOf = (item: Item): ReaderIdeaRow | null => {
    const index = items.indexOf(item);
    const raw = own?.items[index];
    if (
      !own ||
      !raw ||
      !sameItem(raw, item) ||
      reading.note.type === "memory" ||
      reading.note.type === "artifact"
    )
      return null;
    return {
      id: `${reading.note.id}#${index}`,
      note: reading.note,
      index,
      number: raw.number,
      title: raw.title,
      item: raw,
      text: own.raw,
      word: raw.status === null ? null : decisionOf(raw.status).word,
    };
  };
  const { sections } = outlineOf(text);
  // A search's words are marked in the parts drawn as Markdown, and the item that holds them is scrolled to.
  const needle = markdown.needleFor(view, reading.note, sections);
  return sections.map((section, i) => {
    const item = byOffset.get(section.offset);
    if (!item) {
      // A `####` heading under an item: its field lines are drawn at the item's head, once.
      const within = items.find((it) => section.offset >= it.from && section.offset < it.to);
      return markdown.sectionView(
        t,
        within ? keepOf(text, sections, i, within) : section.text,
        i,
        undefined,
        needle,
      );
    }
    const rest = restOf(text, sections, i, item);
    const row = rowOf(item);
    return v_flex()
      .id(`notes-section-${i}`)
      .max_w(760)
      .when(i > 0, (el) => el.mt(14))
      .child(head(t, item))
      .when(Boolean(row), (el) => (row ? el.child(decisionBar(view, t, reading, row)) : el))
      .children(item.fields.map((field, n) => fieldLine(t, field, n)))
      .when(Boolean(rest), (el) =>
        el.child(markdown.sectionView(t, rest, `${i}-rest`, undefined, needle)),
      );
  });
}

function head(t: ReadableTheme, item: Item): Element {
  const { decided, word } = decisionOf(item.status);
  const size = item.size;
  const sizeLabel = size !== null ? sizeOf(size) : undefined;
  return v_flex()
    .gap(2)
    .child(
      h_flex()
        .gap(10)
        .items_baseline()
        .child(div().flex_none().text_size(14).text_color(t.dim).child(`${item.number}.`))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .whitespace_normal()
            .text_size(15)
            .font_semibold()
            .text_color(t.foreground)
            .child(item.title),
        )
        .when(size !== null && sizeLabel !== undefined, (el) =>
          size !== null && sizeLabel !== undefined
            ? el.child(
                div()
                  .flex_none()
                  .text_size(12)
                  .text_color(/^[ML]$/i.test(size) ? t.foreground : t.muted)
                  .child(sizeLabel),
              )
            : el,
        ),
    )
    .child(
      div()
        .whitespace_normal()
        .text_size(12)
        .text_color(decided ? t.foreground : t.dim)
        .child(word ?? "No status recorded"),
    );
}

function fieldLine(t: ReadableTheme, field: ItemField, n: number): Element {
  return h_flex()
    .id(`notes-idea-field-${n}`)
    .gap(10)
    .items_baseline()
    .mt(4)
    .child(
      div()
        .flex_none()
        .w(64)
        .text_size(11)
        .font_semibold()
        .text_color(t.dim)
        .child(field.name.toUpperCase()),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .whitespace_normal()
        .text_size(13)
        .line_height("19px")
        .text_color(t.foreground)
        .child(field.value),
    );
}
