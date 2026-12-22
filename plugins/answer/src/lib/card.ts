/**
 * Which rows a round's card has, for both harnesses: the question, its options with their marks
 * and letters, the write-in, the note, and the closing row's parts. The kit draws each row; a
 * half maps hits onto them and paints them, and sets the markdown blocks and open fields the
 * rows only name. Pure, as the rest of the core.
 */

import {
  CARD_INSET,
  choice,
  closing,
  heading,
  note,
  NOTE_LABEL,
  sectionsOf,
} from "@agents/kit-card/terminal.ts";
import { rail, railRole, type Line } from "@agents/kit-core/lines.ts";
import type { RoundAction } from "./keys.ts";
import type { Field } from "./offer.ts";
import type { Entry, ItemView, View } from "./forms.ts";

// What a half lays the rows on: the card's rail, its inset and its gaps, the kit's.
export { CARD_INSET, NOTE_LABEL, rail, railRole, sectionsOf };

/** One row, or the rows of one part, of a card. `lines` are drawn; `text` is Markdown for the half. */
export type CardRow =
  | { kind: "heading"; lines: Line[] }
  /** The question's own Markdown, under its heading. */
  | { kind: "body"; text: string }
  /** An option, or the write-in (`isWrite`): `entry` indexes the item's entries. */
  | { kind: "choice"; entry: number; isWrite: boolean; lines: Line[] }
  /** An option's detail that is blocks of Markdown, under its row. */
  | { kind: "detail"; entry: number; text: string }
  /** The card's note, or under the closing row the round's. */
  | { kind: "note"; lines: Line[] }
  /** A question back to the agent, while it is written. */
  | { kind: "ask"; lines: Line[] }
  /** What the question recommends and why. */
  | { kind: "recommended"; text: string }
  /** The press that takes a recommendation of several: its words and the hit. */
  | { kind: "take"; text: string; hit?: string }
  /** The row after the last card: the count and Fill prompt. */
  | { kind: "closing"; lines: Line[] };

/** What a card is drawn for, and what each half chooses of what differs between them. */
export type CardState = {
  /** The room in cells the rows wrap to. */
  width: number;
  /** The keyboard is on this card (on the review for the closing row). */
  here: boolean;
  /** The card takes presses: its write-in, note and Take are there to open, its rows have hits. */
  live: boolean;
  /**
   * The names of the controls, by the half's own hit: `activate`, `choose-<entry>`, `write`,
   * `note`, `ask`, `accept`, and on the closing row `round-count`, `round-fill`, `round-take` and
   * `round-note`. A name it gives none has no hit.
   */
  hit?: (name: string) => string | undefined;
  /** The control under the mouse. */
  hovered?: RoundAction;
  /**
   * What is being written in the prompt for this card: its row shows the words as they are typed,
   * and has the pointer. The round's note and a question back have a row meanwhile, empty or not.
   */
  writing?: { field: Field; text: string };
  /** The round was sent. */
  sent?: boolean;
  /** Whether a question's body is a row in every round, or only in a pick list. */
  body: "all" | "picks";
  /**
   * Whether an option's detail is shown whole, with a block of Markdown a row of its own, or
   * clamped to the kit's rows.
   */
  detail: "whole" | "clamped";
  /** Whether the words of an option lose its printed key, or any lettered start. */
  strip: "key" | "any";
  /** Whether the write-in's marks follow the question's (several) or are always single. */
  writeMarks: "question" | "single";
};

/** Markdown that `inline` cannot set: a list, a heading, a quote, a fence or a table. */
const BLOCKS = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>|```|~~~|\|)/m;

/** An option's words without the key a message printed before them. */
export const labelOf = (text: string) => text.replace(/^[A-H0-9]{1,2}[.)]\s*/, "");

const wordsOf = (entry: Entry, item: ItemView, state: CardState): string => {
  if (entry.kind === "write") return item.written || entry.text;
  if (entry.kind === "accept") return entry.text;
  if (state.strip === "any") return labelOf(entry.text);
  return entry.key && entry.text.startsWith(`${entry.key}. `)
    ? entry.text.slice(entry.key.length + 2)
    : entry.text;
};

/**
 * The rows of one card, in the order they stand: a question's (`step` below `view.count`, with
 * `view` at that step) or the closing row's (`step` is `view.count`).
 */
export function cardRows(view: View, step: number, state: CardState): CardRow[] {
  const hit = (name: string) => state.hit?.(name);
  const { here, live, hovered } = state;
  if (step >= view.count) {
    const isNoting = state.writing?.field === "note";
    const hits = live
      ? { count: hit("round-count"), fill: hit("round-fill"), take: hit("round-take") }
      : undefined;
    return [
      {
        kind: "closing",
        lines: closing(
          {
            answered: view.answered,
            total: view.count,
            // While its note is written the pointer stands on the note.
            focused: here && !isNoting,
            hovered:
              hovered?.kind === "top"
                ? "count"
                : hovered?.kind === "fill"
                  ? "fill"
                  : hovered?.kind === "acceptRest"
                    ? "take"
                    : undefined,
            canFill: !!view.reply,
            take: view.rest,
            sent: state.sent,
            hits:
              hits?.count && hits.fill
                ? { count: hits.count, fill: hits.fill, take: hits.take }
                : undefined,
          },
          state.width,
        ),
      },
      ...(view.note || isNoting
        ? [
            {
              kind: "note" as const,
              lines: note(
                {
                  active: here,
                  value: isNoting ? (state.writing?.text ?? "") : view.note,
                  focused: isNoting,
                  hovered: hovered?.kind === "note" && hovered.step === view.count,
                  hit: live ? hit("round-note") : undefined,
                },
                state.width,
              ),
            },
          ]
        : []),
    ];
  }
  const item = view.item;
  if (!item) return [];
  const answered = view.review[step]?.isAnswered ?? false;
  const { writing } = state;
  const rows: CardRow[] = [];
  rows.push({
    kind: "heading",
    lines: heading(
      { title: item.title, label: item.label, active: here, focused: here && !writing, answered },
      state.width,
    ).map((row) => ({ ...row, ...(hit("activate") ? { hit: hit("activate") } : {}) })),
  });
  if (item.body && (state.body === "all" || view.kind === "picks"))
    rows.push({ kind: "body", text: item.body });
  item.entries.forEach((entry, index) => {
    const isWrite = entry.kind === "write";
    const isWriting = isWrite && writing?.field === "write";
    if (isWrite && !live && !entry.isChosen) return;
    const hasBlocks = state.detail === "whole" && !!entry.detail && BLOCKS.test(entry.detail);
    rows.push({
      kind: "choice",
      entry: index,
      isWrite,
      lines: choice(
        {
          active: here,
          key: entry.letter,
          text: isWriting ? writing.text || entry.text : wordsOf(entry, item, state),
          focused: isWriting,
          detail: hasBlocks ? undefined : entry.detail || undefined,
          detailLines: state.detail === "whole" ? Infinity : undefined,
          aside: entry.isRecommended ? "  Recommended" : undefined,
          chosen: entry.isChosen,
          hovered:
            live && hovered?.kind === "pick" && hovered.step === step && hovered.entry === index,
          multiple: isWrite && state.writeMarks === "single" ? undefined : item.isSeveral,
          literal: isWrite,
          hit: hit(isWrite ? "write" : `choose-${index}`),
        },
        state.width,
      ),
    });
    if (hasBlocks) rows.push({ kind: "detail", entry: index, text: entry.detail });
  });
  const ask = hit("ask");
  if (live || item.note)
    rows.push({
      kind: "note",
      lines: note(
        {
          active: here,
          answered,
          value: writing?.field === "note" ? writing.text : item.note,
          focused: writing?.field === "note",
          hovered: hovered?.kind === "note" && hovered.step === step,
          hit: hit("note"),
          // On the keyboard's card only: twelve cards do not each need to say it.
          aside:
            live && here && !writing && ask
              ? {
                  text: "Ask about it",
                  hovered: hovered?.kind === "ask" && hovered.step === step,
                  hit: ask,
                }
              : undefined,
        },
        state.width,
      ),
    });
  if (writing?.field === "ask")
    rows.push({
      kind: "ask",
      lines: note(
        {
          active: here,
          label: "Ask: ",
          invitation: "What do you want to know?",
          value: writing.text,
          focused: true,
        },
        state.width,
      ),
    });
  if (item.recommended) rows.push({ kind: "recommended", text: item.recommended });
  if (live && item.accepts.includes(","))
    rows.push({ kind: "take", text: `Take ${item.accepts}`, hit: hit("accept") });
  return rows;
}
