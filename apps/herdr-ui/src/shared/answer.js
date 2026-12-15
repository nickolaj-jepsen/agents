// What a blocked agent's row and the answer popup make of an agent's pending question. The question
// itself is a label on the agent's terminal, written by its bridge (pi's or Claude Code's) and read
// here with the one reader both ends share (`@agents/herdr/ask.ts`). Any program can label its own
// terminal, so the label is data: read here, drawn as plain text, and never where a key goes or
// which key it is. The only key ever sent is the one the agent's app picks an option with, chosen
// by the option's position.
//
// The sidebar (`nested-spaces`) and the popup (`nested-answer`) both import this file, and the
// build bundles it into each.
import { answerKeys, askLabel, LETTERS, readAsk } from "@agents/herdr/ask.ts";

/** The app a terminal's program reports itself as (`claude-code`, `pi`), or null. */
export const appOf = (t) => t?.report?.app ?? t?.app ?? null;

// Blocked, and not on something the app said is another kind of ask (a permission, a login).
const onQuestion = (t) =>
  t?.status === "blocked" && (t.report?.kind == null || t.report.kind === "question");

/** The question a terminal (`terminals()[i]`) is blocked on, read off its label, or null. */
export function askOf(t) {
  // Only an app whose dialog takes known keys is read: a label on any other terminal is not.
  if (!answerKeys(appOf(t)) || !onQuestion(t)) return null;
  return readAsk(askLabel(t?.labels));
}

/** What a terminal offers: "popup" for one single-select question, "open agent" for a form a key
 *  cannot answer, "none" for pi with no question label or anything not blocked, else "peek". */
export function answerAction(t) {
  if (t?.status !== "blocked") return "none";
  const ask = askOf(t);
  if (ask) return ask.questions.length === 1 && !ask.questions[0].multi ? "popup" : "open agent";
  return appOf(t) === "pi" ? "none" : "peek";
}

/** One text for a question as drawn: header, question, each option's label and description. */
export const questionText = (q) =>
  JSON.stringify([
    q?.header,
    q?.question,
    (q?.options ?? []).map((o) => [o?.label, o?.description]),
  ]);

/** The key to send for option `index`, read just before sending: only while the terminal is still
 *  blocked on the question the popup was opened for (`id`) and that question still reads as the one
 *  drawn (`drawn`, `questionText` of what the popup shows), else null. */
export function answerKey(t, id, index, drawn) {
  if (answerAction(t) !== "popup") return null;
  const ask = askOf(t);
  if (ask.id !== id || typeof drawn !== "string" || questionText(ask.questions[0]) !== drawn)
    return null;
  const n = ask.questions[0].options.length;
  const keys = answerKeys(appOf(t));
  return Number.isInteger(index) && index >= 0 && index < n ? keys[index] : null;
}

/** The option a key the person presses in the popup picks: `a` (or `1`) is the first; -1 for any
 *  other key. */
export const letterIndex = (key) => {
  if (typeof key !== "string" || key.length !== 1) return -1;
  const letter = LETTERS.indexOf(key);
  return letter >= 0 ? letter : "1234".indexOf(key);
};
