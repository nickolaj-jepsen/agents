// The reader's view of an idea or finding file: each numbered item with its size, the status it
// records and its fields, and the words around them as Markdown. A file without numbered items is
// read as Markdown, as it is. Drawn a section a view, as the Markdown reader does, so that the
// contents panel can jump to an item.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { clean } from "@agents/notes/clean.ts";
import { decisionOf, itemsOf, restOf, sizeOf } from "../lists/ideas.pure.js";
import { outlineOf } from "./contents.js";
import * as markdown from "./markdown.js";
import { perText } from "./outline.pure.js";

export const shown = true;

/** What the reader's header calls this kind of note (a finding file is named by `labelOf`). */
export const label = "Ideas";

/** One child per section, so the contents panel lists the headings and jumps to them. */
export const headed = true;

/** What `draw` works out of a text, worked out before it is drawn. */
export function prepare(raw) {
  const text = perText(raw, "ideas.clean", clean);
  perText(text, "ideas.items", (safe) => itemsOf(safe).items);
  outlineOf(text);
}

/** The reader's body. */
export function draw(view, t, reading) {
  // The outline's offsets are in the cleaned text, whose line ends are `\n`: the items' must be too.
  const text =
    reading.body && "text" in reading.body
      ? perText(reading.body.text, "ideas.clean", clean)
      : null;
  const items = text ? perText(text, "ideas.items", (safe) => itemsOf(safe).items) : [];
  if (!text || !items.length) return markdown.draw(view, t, reading);
  const byOffset = new Map(items.map((item) => [item.from, item]));
  const { sections } = outlineOf(text);
  return sections.map((section, i) => {
    const item = byOffset.get(section.offset);
    if (!item) return markdown.sectionView(t, section.text, i);
    const rest = restOf(text, sections, i, item);
    return v_flex()
      .id(`notes-section-${i}`)
      .max_w(760)
      .when(i > 0, (el) => el.mt(14))
      .child(head(t, item))
      .children(item.fields.map((field, n) => fieldLine(t, field, n)))
      .when(Boolean(rest), (el) => el.child(markdown.sectionView(t, rest, `${i}-rest`)));
  });
}

function head(t, item) {
  const { decided, word } = decisionOf(item.status);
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
        .when(item.size !== null, (el) =>
          el.child(
            div()
              .flex_none()
              .text_size(12)
              .text_color(/^[ML]$/i.test(item.size) ? t.foreground : t.muted)
              .child(sizeOf(item.size)),
          ),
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

function fieldLine(t, field, n) {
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
