/**
 * What a key does on a round's cards, for both harnesses: each names its keys as this file does
 * and carries out the action it gets back. Pure, as the rest of the core.
 */

import { digitChoice } from "@agents/kit-card/contract.ts";
import type { ItemView, View } from "./forms.ts";

/** What a press on a round's cards, or a key on them, does. */
export type RoundAction =
  | { kind: "pick"; step: number; entry: number }
  | { kind: "go" | "note" | "ask" | "clear" | "accept"; step: number }
  | { kind: "move"; delta: -1 | 1 }
  /** Back to the first question, scrolled to the top of the round. */
  | { kind: "top" }
  | { kind: "fill" | "send" | "review" | "acceptRest" | "release" | "focus" };

/** Whether a question's only row is its write-in, and it is still empty: Enter opens it. */
export const isOpenWriteIn = (item: ItemView) =>
  item.entries.length === 1 && item.entries[0]?.kind === "write" && !item.written;

/**
 * What `key` does on the round `view` shows; nothing for a key it doesn't take. `key` is the
 * character typed, or `"escape"` and `"enter"` for those keys.
 *
 * `j` and `k` move, `r` goes to the review and back, `n` opens the shown step's note. On the
 * review Enter fills the prompt (with nothing answered it goes to the top), `f` fills and `s`
 * sends, and `y` takes the recommendations left. On a question `?` asks the agent about it, `x`
 * clears its answer and `y` takes a recommendation of several; otherwise they are letters. Enter
 * there opens an empty write-in that is the question's only row, and else fills the prompt once
 * there is a reply. A letter, in either case, picks the entry it keys, and a digit the entry at
 * that place, the write-in included.
 */
export function keyAction(key: string, view: View): RoundAction | undefined {
  if (key === "escape") return { kind: "release" };
  if (key === "r") return { kind: "review" };
  if (key === "n") return { kind: "note", step: view.step };
  if (key === "j" || key === "k") return { kind: "move", delta: key === "j" ? 1 : -1 };
  if (view.isReview) {
    if (key === "enter") return view.reply ? { kind: "fill" } : { kind: "top" };
    if (view.reply && key === "f") return { kind: "fill" };
    if (view.reply && key === "s") return { kind: "send" };
    if (view.rest && key === "y") return { kind: "acceptRest" };
  }
  const { item } = view;
  if (!item) return undefined;
  if (key === "enter") {
    if (isOpenWriteIn(item)) return { kind: "pick", step: view.step, entry: 0 };
    return view.reply ? { kind: "fill" } : undefined;
  }
  if (key === "?") return { kind: "ask", step: view.step };
  if (view.review[view.step]?.isAnswered && key === "x") return { kind: "clear", step: view.step };
  if (item.accepts.includes(",") && key === "y") return { kind: "accept", step: view.step };
  const digit = digitChoice(key);
  // Where two entries share a letter the later one, the write-in, has it.
  const entry =
    digit >= 0
      ? digit
      : key.length === 1
        ? item.entries.map((row) => row.letter).lastIndexOf(key.toUpperCase())
        : -1;
  return entry < 0 || !item.entries[entry] ? undefined : { kind: "pick", step: view.step, entry };
}
