/**
 * An agent's pending question as the value of the `ASK` label: what the bridge writes (`askValue`)
 * and what Herdr's UI reads back (`readAsk`). Both ends are here so they cannot disagree about the
 * version, the caps or which characters are safe to draw; `ask.spec.ts` sends one through the other.
 *
 * pi's `ask_user_question` (`plugins/questions`) and Claude Code's `AskUserQuestion` take the same
 * input, so one value serves both.
 *
 * The value is data. A reader draws it as plain text and never takes a key, or where a key goes,
 * from it: the only key ever sent is the one `answerKeys` gives the app for an option's position.
 */
import { ASK, LEGACY_ASK } from "./labels.ts";
import { bounded, isRecord, parseValue, plainText, written } from "./text.ts";

export { plainText };

/** The tool whose call is the question, by the app that reports it. */
export const ASK_TOOLS: Readonly<Record<string, string>> = {
  pi: "ask_user_question",
  "claude-code": "AskUserQuestion",
  antigravity: "ask_question",
};
/** pi's tool (`plugins/questions`). */
export const ASK_TOOL = "ask_user_question";

/** The value's version: a reader takes this one and no other. */
export const ASK_VERSION = 1;

/** How many questions a value holds, and how many options a question. */
export const MAX_QUESTIONS = 4;
export const MAX_OPTIONS = 4;
/** A question a letter can answer has at least this many options. */
export const MIN_OPTIONS = 2;

/** The longest string of each kind: the writer cuts to these, and a longer one was not written by it. */
export const ASK_CAPS = { id: 200, header: 200, label: 200, question: 2000, description: 1000 };

/** More than the writer produces (four questions at their caps are about 28000 characters). */
export const MAX_VALUE = 40000;

/** The letters a person picks the options by, by position, whichever app asked. */
export const LETTERS = "abcd";

/**
 * The key each app's dialog takes to pick an option, by position: pi's dialog letters them, Claude
 * Code's numbers them. An app not here is not answered from outside its terminal.
 */
const ANSWER_KEYS: Readonly<Record<string, string>> = {
  pi: LETTERS,
  "claude-code": "1234",
  antigravity: "1234",
};

/** The keys that pick the options of `app`'s dialog, by position, or null for an app not known. */
export const answerKeys = (app: unknown): string | null =>
  typeof app === "string" && Object.hasOwn(ANSWER_KEYS, app) ? (ANSWER_KEYS[app] ?? null) : null;

/** The question label of a terminal's labels: `ASK`, else where an older pi bridge wrote it. */
export const askLabel = (labels: unknown): unknown =>
  isRecord(labels) ? labels[ASK] || labels[LEGACY_ASK] : undefined;

export type AskOption = { label: string; description: string };
export type AskQuestion = {
  header: string;
  question: string;
  multi: boolean;
  options: AskOption[];
};
export type Ask = { id: string; questions: AskQuestion[] };

const plain = isRecord;

/**
 * The label value of one question call (`ASK_TOOLS`), or nothing if its input has no questions.
 * A label holds 100 KB, so the caps only bound the noise.
 */
export function askValue(id: string, args: unknown): string | undefined {
  const raw = plain(args) ? args.questions : undefined;
  if (!Array.isArray(raw)) return undefined;
  const questions: AskQuestion[] = raw.slice(0, MAX_QUESTIONS).map((q: unknown) => {
    const question = plain(q) ? q : {};
    const options: unknown[] = Array.isArray(question.options)
      ? question.options.slice(0, MAX_OPTIONS)
      : [];
    return {
      header: written(question.header, ASK_CAPS.header),
      question: written(question.question, ASK_CAPS.question),
      multi: question.multiSelect === true || question.is_multi_select === true,
      options: options.map((o) => {
        if (typeof o === "string") {
          return { label: written(o, ASK_CAPS.label), description: "" };
        }
        const option = plain(o) ? o : {};
        return {
          label: written(option.label, ASK_CAPS.label),
          description: written(option.description, ASK_CAPS.description),
        };
      }),
    };
  });
  if (!questions.length) return undefined;
  return JSON.stringify({ v: ASK_VERSION, id: written(id, ASK_CAPS.id), questions });
}

const text = bounded;
const shown = (v: unknown, max: number): string | null => {
  const t = text(v, max);
  return t !== null && t.trim() ? t : null;
};
const count = (v: unknown, min: number, max: number): v is unknown[] =>
  Array.isArray(v) && v.length >= min && v.length <= max;

/**
 * The question a label value holds, or null for anything that is not a value of this version
 * within the caps: one to four questions, each with a question to show and two to four options
 * with a label to show.
 */
export function readAsk(value: unknown): Ask | null {
  const raw = parseValue(value, MAX_VALUE);
  if (!plain(raw) || raw.v !== ASK_VERSION || !count(raw.questions, 1, MAX_QUESTIONS)) return null;
  const id = text(raw.id, ASK_CAPS.id);
  if (!id) return null;
  const questions: AskQuestion[] = [];
  for (const q of raw.questions) {
    if (!plain(q) || typeof q.multi !== "boolean" || !count(q.options, MIN_OPTIONS, MAX_OPTIONS))
      return null;
    const header = text(q.header, ASK_CAPS.header);
    const question = shown(q.question, ASK_CAPS.question);
    if (header === null || question === null) return null;
    const options: AskOption[] = [];
    for (const o of q.options) {
      const label = plain(o) ? shown(o.label, ASK_CAPS.label) : null;
      const description = plain(o) ? text(o.description, ASK_CAPS.description) : null;
      if (label === null || description === null) return null;
      options.push({ label, description });
    }
    questions.push({ header, question, multi: q.multi, options });
  }
  return { id, questions };
}
