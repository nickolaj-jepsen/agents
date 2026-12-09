// What a blocked agent's row and the answer popup make of pi's pending question. The question
// itself is a label on pi's terminal, written by the bridge and read here with the one reader both
// ends share (`@agents/herdr/ask.ts`). Any program can label its own terminal, so the label is data:
// read here, drawn as plain text, and never where a key goes or which key it is. The only key ever
// sent is a letter picked by position among the options.
//
// The sidebar (`nested-spaces`) and the popup (`nested-answer`) both import this file, and the
// build bundles it into each.
import { LETTERS, readAsk } from "@agents/herdr/ask.ts";
import { ASK } from "@agents/herdr/labels.ts";

const onQuestion = (t) => t?.status === "blocked" && t.report?.kind === "question";

/** What a terminal (`terminals()[i]`) offers: "popup" for one single-select question, "open
 *  agent" for a form a letter cannot answer, "peek" for an agent that is not pi (a label there is not
 *  read), "none" for pi with no label or anything not blocked. */
export function answerAction(t) {
  if (t?.status !== "blocked") return "none";
  const pi = (t.report?.app ?? t.app) === "pi";
  // A label outlives a pi that died without cleaning up: only pi's own terminal is read for it.
  const ask = pi && onQuestion(t) ? readAsk(t.labels?.[ASK]) : null;
  if (ask) return ask.questions.length === 1 && !ask.questions[0].multi ? "popup" : "open agent";
  return pi ? "none" : "peek";
}

/** One text for a question as drawn: header, question, each option's label and description. */
export const questionText = (q) =>
  JSON.stringify([
    q?.header,
    q?.question,
    (q?.options ?? []).map((o) => [o?.label, o?.description]),
  ]);

/** The letter to send for option `index`, read just before sending: only while the terminal is
 *  still blocked on the question the popup was opened for (`id`) and that question still reads as
 *  the one drawn (`drawn`, `questionText` of what the popup shows), else null. */
export function answerKey(t, id, index, drawn) {
  if (answerAction(t) !== "popup") return null;
  const ask = readAsk(t.labels[ASK]);
  if (ask.id !== id || typeof drawn !== "string" || questionText(ask.questions[0]) !== drawn)
    return null;
  const n = ask.questions[0].options.length;
  return Number.isInteger(index) && index >= 0 && index < n ? LETTERS[index] : null;
}

/** The option a key picks: `a` is the first; -1 for any other key. */
export const letterIndex = (key) =>
  typeof key === "string" && key.length === 1 ? LETTERS.indexOf(key) : -1;
