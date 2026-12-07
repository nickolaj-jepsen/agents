// pi's pending question, as the label `fireproof.pi-ask` the nixos bridge sets on pi's terminal
// (parent/herdr/ask.ts), and what a blocked agent's row and the answer popup make of it. Any
// program can label its own terminal, so the label is data: read here, drawn as plain text, and
// never where a key goes or which key it is. The only key ever sent is a letter picked by
// position among the options. `nested-spaces/answer.js` is a copy (a mod imports only files beside
// it); `answer.spec.ts` holds the two to the same text.

export const ASK = "fireproof.pi-ask";

const LETTERS = "abcd";
// The bridge's caps (ask.ts): a longer string was not written by it.
const MAX = { id: 200, header: 200, label: 200, question: 2000, description: 1000 };
// More than the bridge writes (4 questions at their caps are about 28000 characters).
const MAX_LABEL = 40000;
// Control characters, every format character (zero-width, bidi, soft hyphen, tags...), the line and
// paragraph separators, and the fillers that draw as blanks: all become spaces.
const UNSAFE = /[\x00-\x1f\x7f-\x9f\p{Cf}\p{Zl}\p{Zp}\u061c\u115f\u1160\u180e\u2800\u3164\uffa0]/gu;

const plain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v, max) => (typeof v === "string" && v.length <= max ? v.replace(UNSAFE, " ") : null);
/** A string from a terminal as plain one-line text: unsafe characters as spaces, trimmed, cut to `max`. */
export const plainText = (v, max) =>
  typeof v === "string" ? v.replace(UNSAFE, " ").trim().slice(0, max) : "";
const shown = (v, max) => {
  const t = text(v, max);
  return t !== null && t.trim() ? t : null;
};
const count = (v, min, max) => Array.isArray(v) && v.length >= min && v.length <= max;

/** The question a label holds, `{id, questions: [{header, question, multi, options: [{label,
 *  description}]}]}`, or null for anything that is not a label of version 1 within the caps. */
export function readAsk(value) {
  if (typeof value !== "string" || !value || value.length > MAX_LABEL) return null;
  let raw;
  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }
  if (!plain(raw) || raw.v !== 1 || !count(raw.questions, 1, 4)) return null;
  const id = text(raw.id, MAX.id);
  if (!id) return null;
  const questions = [];
  for (const q of raw.questions) {
    if (!plain(q) || typeof q.multi !== "boolean" || !count(q.options, 2, 4)) return null;
    const header = text(q.header, MAX.header);
    const question = shown(q.question, MAX.question);
    if (header === null || question === null) return null;
    const options = [];
    for (const o of q.options) {
      const label = plain(o) ? shown(o.label, MAX.label) : null;
      const description = plain(o) ? text(o.description, MAX.description) : null;
      if (label === null || description === null) return null;
      options.push({ label, description });
    }
    questions.push({ header, question, multi: q.multi, options });
  }
  return { id, questions };
}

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
