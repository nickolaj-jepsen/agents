// A note as Markdown: the reader's view for every kind that has no view of its own.
import { div, type AsyncContext, type Color, type Context, type Element } from "gpui-kit";
import { settings } from "herdr";
import { TextView } from "gpui-base";
import type { ReadableTheme } from "../colors.pure.ts";
import { rangesOf } from "../lists/search.pure.ts";
import { marks, type ReaderGroup, type ReaderNote } from "../reader-state.ts";
import type { Body } from "../work.ts";
import { scrollToSection, type ScrollView } from "./contents.ts";
import { frontLines, type Heading, type Section } from "./contents.pure.ts";
import { openable } from "./links.pure.ts";
import { outlineOf, type Arrange } from "./outline.pure.ts";

export const shown = true;

/** What the header calls a note with no kind of its own. */
export const label = "Note";

/** The note's headings are listed in the contents panel and jumped to: it is drawn a section a view. */
export const headed = true;

export interface ReadingWhere {
  root?: string | null;
  shelf?: string | null;
  memory?: string | null;
}

export interface Reading<N extends ReaderNote = ReaderNote> {
  note: N;
  body?: Body;
  path?: string;
  groups?: readonly ReaderGroup<N>[];
  where?: ReadingWhere;
}

export interface ReaderActionButton {
  id: string;
  label: string;
  icon?: string;
  tooltip?: string | null;
  disabled?: boolean;
  primary?: boolean;
  run: (cx: Context) => void;
}

export interface ReaderActionElement {
  element: Element;
}

export type ReaderAction = ReaderActionButton | ReaderActionElement;

export interface MarkdownView extends ScrollView {
  async?: Pick<AsyncContext, "spawn"> | null;
  hint: (t: ReadableTheme, text: string) => Element;
  notice: (t: ReadableTheme, text: string, warn?: boolean) => Element;
}

export interface DrawTextOptions {
  arrange?: Arrange;
  accent?: (heading: Heading | undefined) => Color | undefined;
}

const monoFont = (): string => {
  const font = settings().font_family;
  return typeof font === "string" ? font : "JetBrains Mono";
};

/**
 * The reader's body: the note's words, selectable, one view of Markdown for each section (the
 * words from one heading to the next) so that the contents panel can bring a section to the top.
 * Each section is a direct child of the scrolling body, which `draw` returns as an array.
 */
export function draw(view: MarkdownView, t: ReadableTheme, reading: Reading): Element | Element[] {
  return drawText(view, t, reading);
}

/**
 * `draw` for a kind that lays the sections out in its own order (`arrange`) and sets some off with a
 * bar at the left (`accent(heading)`: its colour, or nothing).
 */
export function drawText(
  view: MarkdownView,
  t: ReadableTheme,
  { body, note }: Reading,
  { arrange, accent }: DrawTextOptions = {},
): Element | Element[] {
  if (note.kind === "html")
    return view.hint(t, "An HTML note is opened in the browser, not read in here.");
  if (!body) return view.hint(t, "Reading…");
  if ("problem" in body) return view.notice(t, body.problem, true);
  if (!body.text.trim()) return view.hint(t, "This note is empty.");
  const { sections, headings } = outlineOf(body.text, arrange);
  const needle = needleFor(view, note, sections);
  return sections.map((section, i) =>
    sectionView(
      t,
      section.text,
      i,
      accent?.(headings.find((heading) => heading.id === section.id)),
      needle,
    ),
  );
}

/**
 * The words a search opened `note` on, or "": the section of `sections` that holds them is brought
 * to the top once, after the body is drawn. A reader that draws part of a note itself calls this
 * with the sections it lays out one view each, and hands the needle to `sectionView`.
 */
export function needleFor(
  view: Pick<MarkdownView, "async" | "bodyScroll">,
  note: Pick<ReaderNote, "file">,
  sections: readonly Pick<Section, "text">[],
): string {
  const needle = marks.file === note.file ? marks.needle : "";
  if (needle && !marks.scrolled) {
    const at = sections.findIndex((section) => section.text.toLowerCase().includes(needle));
    marks.scrolled = true;
    if (at >= 0 && view.async)
      view.async.spawn(async (cx) => {
        await cx.sleep(80);
        scrollToSection(view, sections.length, at, cx);
      });
  }
  return needle;
}

/**
 * One section's view of Markdown, `i`th of the body: a reader that draws part of it differently
 * keeps these ids. `bar` is the colour of a line at its left, for a section that stands out.
 */
export function sectionView(
  t: ReadableTheme,
  text: string,
  i: number | string,
  bar?: Color,
  needle = "",
): Element {
  const front = frontLines(text);
  if (front)
    return div()
      .id(`notes-section-${i}`)
      .max_w(760)
      .pb(6)
      .children(
        front.map((line) =>
          div()
            .text_size(12)
            .line_height("18px")
            .font_family(monoFont())
            .text_color(t.dim)
            .child(line),
        ),
      );
  // Raw HTML shows as the text it is, and only web and mail links are followed (`links.pure.ts`).
  const md = TextView.markdown(`notes-window-md-${i}`, text)
    .raw_html(false)
    .on_link_click((url, cx) => {
      if (openable(url)) cx.open_url(url.trim());
    });
  // The words a search opened the note on, painted behind them (offsets are in this section's source).
  for (const range of rangesOf(text, needle))
    md.highlight_range(range.start, range.end, `${t.foreground}40`);
  return (
    div()
      .id(`notes-section-${i}`)
      .max_w(760)
      // The space a heading has above it inside one view is lost between views.
      .when(typeof i === "number" && i > 0, (el) => el.mt(10))
      .when(Boolean(bar), (el) => (bar ? el.border_l(2).border_color(bar).pl(10) : el))
      .child(md.id(`notes-window-md-${i}`).selectable(true).text_size(13).text_color(t.foreground))
  );
}
