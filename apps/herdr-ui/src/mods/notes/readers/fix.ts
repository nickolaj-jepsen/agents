// The reader's view of a doc fix: the file, what it should say, and the evidence. A file docfix
// cannot read is drawn as Markdown, as it is.
import { div, type Color, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings } from "herdr";
import type { ReadableTheme } from "../colors.pure.ts";
import type { Said, Spawn } from "../controller.ts";
import { herdrHost } from "../host.ts";
import { undoWords } from "../lists/acts.ts";
import { applyPaste, batchesIn, dismissOnce, undoOnce } from "../lists/fixes.act.ts";
import { fixView, type FixViewEvidence } from "../lists/fixes.pure.ts";
import { pasteActions, say } from "../paste.ts";
import type { SaidView } from "../paste.pure.ts";
import * as markdown from "./markdown.ts";
import type { MarkdownView, ReaderAction, Reading } from "./markdown.ts";
import { perText } from "./outline.pure.ts";

export const shown = true;

/** What the reader's header calls this kind of note. */
export const label = "Doc fix";

export interface FixReaderView extends MarkdownView, SaidView<Said> {
  spawnFor: (cx: Context) => Spawn;
}

const monoFont = (): string => {
  const font = settings().font_family;
  return typeof font === "string" ? font : "JetBrains Mono";
};

const caption = (t: ReadableTheme, text: string): Element =>
  div().text_size(11).font_semibold().text_color(t.dim).mt(14).mb(4).child(text);

const body = (text: string, color: Color): Element =>
  div().whitespace_normal().text_size(13).line_height("19px").text_color(color).child(text);

/**
 * Apply and Dismiss for a fix that is open, Undo while the last dismissal can be taken back. The
 * file is the one the reader opened (`reading.note`), whatever the text says.
 */
export function actions(view: FixReaderView, t: ReadableTheme, reading: Reading): ReaderAction[] {
  const text = reading.body && "text" in reading.body ? reading.body.text : undefined;
  // What a write compares with is the file's own text, not the cleaned one drawn.
  const raw = reading.body && "text" in reading.body ? reading.body.raw : undefined;
  const where = { shelf: reading.where?.shelf, memory: reading.where?.memory ?? null };
  const open = text !== undefined && perText(text, "fix.view", fixView)?.status === "open";
  const out: ReaderAction[] = [];
  if (open) {
    const apply = pasteActions(view, t, {
      id: "notes-fix-apply",
      verb: "Apply",
      text: () => applyPaste([{ note: reading.note }], () => text),
      tooltip: "Pastes docfix's prompt for this fix, without pressing Enter",
    });
    out.push(apply.main);
    if (apply.menu) out.push(apply.menu);
    out.push({
      id: "notes-fix-dismiss",
      label: "Dismiss",
      tooltip: "Marks the fix dismissed; Undo puts it back",
      run: (cx) =>
        view.spawnFor(cx)(async () => {
          if (raw === undefined) {
            say(view, {
              text: "This fix can't be read as it is on disk: nothing was written.",
              warn: true,
            });
            return;
          }
          const said = await dismissOnce(herdrHost(), where, [{ note: reading.note, text: raw }]);
          if (said) say(view, { text: said.text, warn: said.warn });
        }),
    });
  }
  const latest = batchesIn(where.shelf).at(-1);
  if (latest?.some((d) => d.note.id === reading.note.id)) {
    out.push({
      id: "notes-fix-undo",
      ...undoWords(latest, "fix"),
      run: (cx) =>
        view.spawnFor(cx)(async () => {
          const said = await undoOnce(herdrHost(), where);
          if (said) say(view, said);
        }),
    });
  }
  return out;
}

/** The reader's body: three parts, each under a caption, in one column. */
export function draw(view: MarkdownView, t: ReadableTheme, reading: Reading): Element | Element[] {
  const text = reading.body && "text" in reading.body ? reading.body.text : null;
  const fix = text === null ? null : perText(text, "fix.view", fixView);
  if (!fix) return markdown.draw(view, t, reading);
  return [
    v_flex()
      .id("notes-fix")
      .max_w(760)
      .child(caption(t, "FILE").mt(0))
      .child(
        h_flex()
          .gap(10)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .whitespace_normal()
              .text_size(13)
              .font_family(monoFont())
              .text_color(t.foreground)
              .child(fix.target),
          )
          .child(div().flex_none().text_size(12).text_color(t.muted).child(fix.kind))
          .when(fix.status !== "open", (el) =>
            el.child(div().flex_none().text_size(12).text_color(t.dim).child(fix.status)),
          ),
      )
      .child(caption(t, "IT SHOULD SAY"))
      .child(body(fix.claim, t.foreground))
      .child(caption(t, fix.evidence.length > 1 ? `EVIDENCE (${fix.evidence.length})` : "EVIDENCE"))
      .children(
        fix.evidence.length
          ? fix.evidence.map((piece, i) => evidence(t, piece, i))
          : [body("No evidence was filed.", t.dim)],
      ),
  ];
}

function evidence(t: ReadableTheme, piece: FixViewEvidence, i: number): Element {
  return v_flex()
    .id(`notes-fix-evidence-${i}`)
    .gap(4)
    .mb(10)
    .child(div().text_size(12).text_color(t.dim).child(piece.label))
    .children(
      piece.blocks.map((block) =>
        v_flex()
          .gap(2)
          .when(Boolean(block.heading), (el) =>
            el.child(div().text_size(12).font_semibold().text_color(t.muted).child(block.heading)),
          )
          .children(block.lines.map((line) => body(line, t.foreground)))
          .children(
            block.items.map((item) =>
              div()
                .whitespace_normal()
                .text_size(12)
                .font_family(monoFont())
                .text_color(t.muted)
                .child(`${item.kind}  ${item.value}`),
            ),
          ),
      ),
    );
}
