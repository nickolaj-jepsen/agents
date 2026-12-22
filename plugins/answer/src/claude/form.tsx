import type { Button } from "@agents/kit-buttons/contract.ts";
import { buttonRow } from "@agents/kit-buttons/gui.tsx";
import { takeLabel, type Choice } from "@agents/kit-card/contract.ts";
import {
  choices as choicesGui,
  heading as headingGui,
  note as noteGui,
  sections,
  steps,
  summary as summaryGui,
} from "@agents/kit-card/gui.tsx";
import type { Gui } from "@agents/kit-core/paint/gui.tsx";
import { frameTop } from "@agents/kit-frame/gui.tsx";
import { prose as proseGui } from "@agents/kit-prose/gui.tsx";
import { fieldEvents } from "./transcript";
import type { Current } from "./types.d.ts";

export type FormHandlers = {
  writeHit: string;
  noteHit: string;
  onInput: (field: "write" | "note", text: string) => void;
  onSubmitWrite: (text: string) => unknown;
  onSubmitNote: (text: string) => unknown;
};

/**
 * A graphical surface's form: the way out, the steps as tabs, then the question with its answers
 * and note, or the review. A field is always drawn where it belongs, so a click lands in it: a
 * press that reveals one would leave the focus on the press.
 */
export function renderForm(c: Current, base: Gui, handlers: FormHandlers): JSX.Element {
  const { view, editing } = c;
  const { item } = view;
  const typing = (name: "write" | "note", submit: (text: string) => unknown) => ({
    input: (text: string) => handlers.onInput(name, text),
    submit,
  });
  const g = fieldEvents(base, {
    [handlers.writeHit]: typing("write", handlers.onSubmitWrite),
    [handlers.noteHit]: typing("note", handlers.onSubmitNote),
  });
  const head = sections(
    g,
    frameTop(g, { title: view.title, actions: [{ hotkey: "", label: "close", hit: "quit" }] }),
    steps(g, [
      ...view.review.map((row, i) => ({
        short: row.label,
        done: row.isAnswered,
        current: !view.isReview && i === view.step,
        hit: `q${i}`,
      })),
      { short: "Review", current: view.isReview, hit: "review" },
    ]),
  );
  /** An action of the row at the foot. */
  const act = (hit: string, label: string, isLit = false): Button => ({
    hotkey: "",
    label,
    hit,
    isLit,
  });

  if (!item)
    // Each question with its answer and note: its label in the label column. The steps above go back.
    return sections(
      g,
      head,
      ...view.review.map((row) =>
        summaryGui(g, {
          label: row.label,
          title: row.title,
          values: row.isAnswered ? [{ text: row.shown, literal: true }] : [],
          note: row.note,
        }),
      ),
      noteGui(g, {
        value: view.note,
        hit: handlers.noteHit,
        invitation: "Add a note on the whole round",
      }),
      buttonRow(g, {
        rows: [
          [
            act("send", "send", Boolean(view.reply)),
            act("fill", "fill the prompt"),
            ...(view.rest ? [act("rest", takeLabel(view.rest))] : []),
          ],
        ],
      }),
    );

  const several = item.isSeveral;
  const isChosen = item.entries.some((row) => row.isChosen);
  const isNoteShown = isChosen || editing === "note" || !!item.note;
  const answered = view.review[view.step]?.isAnswered;
  const choices: Choice[] = item.entries.map((row, k) => {
    if (row.kind === "write")
      // The field itself is the row: a click in it is what opens it.
      return {
        key: "",
        text: item.written || row.text,
        literal: true,
        chosen: row.isChosen,
        answered,
        hit: handlers.writeHit,
        invitation: row.text,
      };
    return {
      key: row.letter,
      text: row.kind === "accept" ? row.text : row.text.replace(/^[A-H0-9]{1,2}[.)]\s*/, ""),
      aside: row.isRecommended ? "Recommended" : undefined,
      detail: row.detail || undefined,
      chosen: row.isChosen,
      multiple: several,
      answered,
      hit: `e${k}`,
    };
  });
  const body = [item.body, item.recommended ? `**Recommended:** ${item.recommended}` : ""]
    .filter(Boolean)
    .join("\n\n");
  return sections(
    g,
    head,
    headingGui(g, { title: item.title }),
    // Whole: the band scrolls, so the question is never cut behind a More.
    body ? proseGui(g, { text: body }) : null,
    choicesGui(g, choices),
    isNoteShown
      ? noteGui(g, { value: item.note, hit: handlers.noteHit, invitation: "Add a note" })
      : null,
    buttonRow(g, {
      rows: [
        [
          act("skip", "skip"),
          ...(isChosen || isNoteShown ? [] : [act("note", "add note")]),
          // One press takes a recommendation of several options; one is a press on its row.
          ...(item.canAccept && item.accepts.includes(",")
            ? [act("accept", `Take ${item.accepts}`)]
            : []),
          // The way on, with this one answered and every other too, is the review.
          ...(isChosen || several
            ? [act("next", view.answered === view.count ? "Review" : "Next", isChosen)]
            : []),
        ],
      ],
    }),
  );
}
