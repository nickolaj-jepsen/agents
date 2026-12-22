/**
 * Answers typed in the prompt, `1a 2b 3 yes, but only on main`, read onto a round's cards. Pure, as
 * the rest of the core.
 *
 * What is read is sent as answers, so a message that only might be some is left alone. The text has
 * to open with a question's label and an answer to it: a key of the question's (`1a`, `1 a`), a yes
 * or a no, or words after a colon (`1: keep both`). A numbered list of things to do, `10:30 works`
 * and `3 things first` are messages. Once it has opened so, the labels after it are read more freely.
 */
import {
  type Answer,
  type Draft,
  type Form,
  type FormItem,
  type Held,
  newDraft,
  NO_ANSWER,
  recommendationChoice,
  reply,
  takesSeveral,
} from "./forms.ts";

/** What one question was given. No `answer` is one named with only a note. */
type Given = { index: number; answer: Answer | null; note?: string };

export type Typed = {
  /** The round with what was typed on it. */
  held: Held;
  /** The questions typed, in order. */
  indices: number[];
  /** What follows the answers after a blank line: a message of its own, sent under them. */
  rest: string;
  /** All that was typed is one question back, `Q5: how would that work?`: it answers nothing. */
  isAsking: boolean;
};

/** Longer than answers get: a pasted file is not read on every key. */
const LONGEST = 6000;

/** A word that can stand between a key and the condition put on it. */
const JOINS = "but|and|with|if|only|though|except|unless|plus|because|since|when|for|as";
/** What may follow a key or a yes that has a space before it: "3 a day" is no pick of A. */
const ENDS = new RegExp(String.raw`^(?:$|\s*[,.;:!)\n]|\s+(?:${JOINS})\b|\s*[–—-]\s)`, "i");
const KEYS =
  /^([a-h])((?:\s*(?:,|\+|&|\/|\band\b)\s*[a-h](?![\p{L}\p{N}'’]))*)(?![\p{L}\p{N}'’])/iu;
const WORD = /^(yes|yep|yeah|no|nope|ok|okay|agreed)(?![\p{L}\p{N}'’])/iu;
const YES = /^(?:yes|yep|yeah|ok|okay|agreed)$/i;

/** The option keys a card shows for `item`: those printed, or in a pick list its rows' letters. */
const keysOf = (item: FormItem) =>
  item.options.map((option, i) => option.key || String.fromCharCode(65 + i));

/** The options `words` opens with the keys of, and how much of it they take. */
function keysAt(item: FormItem, words: string): { indices: number[]; length: number } | null {
  const found = KEYS.exec(words);
  if (!found) return null;
  const keys = keysOf(item);
  const all = [found[1] ?? "", ...(found[2]?.match(/[a-h](?![\p{L}])/giu) ?? [])];
  const indices = all.map((key) => keys.indexOf(key.toUpperCase()));
  if (indices[0] === -1) return null;
  // `1a, b…` where the question has no B is A and words after it.
  if (indices.includes(-1)) return { indices: indices.slice(0, 1), length: 1 };
  return { indices: [...new Set(indices)].sort((a, b) => a - b), length: found[0].length };
}

/** A label at the start of some words: its question, what it took, and how sure it is one. */
type LabelAt = {
  index: number;
  length: number;
  /** An answer follows it that can be nothing else: a key, a yes or a no. */
  isSure: boolean;
  /** `Q3:` or `3:`, which words can follow. */
  isNamed: boolean;
};

function labelAt(form: Form, words: string): LabelAt | null {
  const found = /^(q(?:uestion)?\s*)?(\d{1,3})(?!\d)/i.exec(words);
  if (!found) return null;
  const [name, q, n = ""] = found;
  const labels = form.items.map((item) => item.label);
  const index = q || !labels.includes(n) ? labels.indexOf(`Q${n}`) : labels.indexOf(n);
  const at = index < 0 && q ? labels.indexOf(n) : index;
  const item = form.items[at];
  if (!item) return null;
  const after = words.slice(name.length);
  const [mark = ""] = /^(?:\s*[:=](?!\d)\s*|[.)](?=\s)\s*|\s+[–—-]\s+|\s+)/.exec(after) ?? [];
  const body = after.slice(mark.length);
  const keys = keysAt(item, body);
  const answer = keys?.length ?? WORD.exec(body)?.[0].length ?? 0;
  const next = body.slice(answer);
  // A key right after the number (`1a`) says it alone; one apart from it has to end there.
  const isSure =
    answer > 0 &&
    ((mark === "" && !!keys) ||
      (mark !== "" && (ENDS.test(next) || !!labelAt(form, next.trimStart())?.isSure)));
  const isNamed = /[:=]/.test(mark) || (!!q && mark.trim() !== "");
  return isSure || mark ? { index: at, length: name.length + mark.length, isSure, isNamed } : null;
}

/** Whether `words` are an answer and nothing more, so that any label may follow them. */
function isWhole(item: FormItem, words: string): boolean {
  const said = words.trim().replace(/[.,;!]+$/, "");
  return (keysAt(item, said)?.length ?? WORD.exec(said)?.[0].length) === said.length;
}

/** Lines that hang under a first one, without the indent the reply gives them. */
const flush = (text: string, indent: number) =>
  text
    .split("\n")
    .map((row, i) => (i ? row.replace(new RegExp(`^ {0,${indent}}`), "") : row))
    .join("\n")
    .trim();

const NOTE = /(?:^|\n)[ \t]+Note:[ \t]*/;

/** The words after a label as an answer: keys pick, with the rest of the words as the note. */
function given(item: FormItem, index: number, body: string): Given {
  const [head = "", ...noted] = body.split(NOTE);
  const said = flush(head, item.label.length + 2);
  const written = noted.length ? { note: flush(noted.join("\n"), 10) } : {};
  if (!said || said === NO_ANSWER) return { index, answer: null, ...written };
  const keys = keysAt(item, said);
  if (keys) {
    const more = said.slice(keys.length).replace(/^[\s,.;:!)–—-]+/, "");
    const answer: Answer | null = takesSeveral(item)
      ? { kind: "options", indices: keys.indices }
      : keys.indices.length === 1
        ? { kind: "option", index: keys.indices[0] ?? 0 }
        : null;
    // Two keys where one is asked for are the person's own words.
    if (!answer) return { index, answer: { kind: "text", text: said }, ...written };
    return { index, answer, ...written, ...(more && !noted.length ? { note: more } : {}) };
  }
  const isYes = YES.test(said.replace(/[.!]+$/, ""));
  const takes =
    isYes && !item.options.length && recommendationChoice(item.recommended ?? "").tag === "Yes";
  return { index, answer: takes ? { kind: "accept" } : { kind: "text", text: said }, ...written };
}

/** What was read: the answers, the round's note if it was typed, and what follows them all. */
type Read = { all: Given[]; note: string | undefined; rest: string };

const OVERALL = /^Overall:\s*/;

/** The labelled answers `text` is made of, or null when it is a message. */
function labelled(form: Form, text: string): Read | null {
  const all: Given[] = [];
  const seen = new Set<number>();
  const start = text.length - text.trimStart().length;
  const first = labelAt(form, text.slice(start));
  if (!first || !(first.isSure || first.isNamed)) return null;
  let note: string | undefined;
  let rest = "";
  let label: LabelAt | null = first;
  let at = start;
  while (label) {
    const { index } = label;
    const item: FormItem | undefined = form.items[index];
    if (!item) return null;
    seen.add(index);
    const from: number = at + label.length;
    const breaks = /\n[ \t]*\n\s*|\n[ \t]*|[,;]\s*|[ \t]+/g;
    breaks.lastIndex = from;
    let end = text.length;
    let next: LabelAt | null = null;
    for (let gap = breaks.exec(text); gap; gap = breaks.exec(text)) {
      const after = gap.index + gap[0].length;
      const words = text.slice(after);
      const isLine = gap[0].includes("\n");
      if (isLine && OVERALL.test(words)) {
        const [said = "", ...more] = words.replace(OVERALL, "").split(/\n[ \t]*\n/);
        note = flush(said, 9);
        rest = more.join("\n\n");
        end = gap.index;
        break;
      }
      const found = labelAt(form, words);
      const isLabel =
        found &&
        !seen.has(found.index) &&
        (found.isSure ||
          (found.isNamed && !/^[ \t]+$/.test(gap[0])) ||
          // Whoever answers line by line goes on so.
          (isLine && !/\n[ \t]*\n/.test(gap[0])) ||
          isWhole(item, text.slice(from, gap.index)));
      if (isLabel) {
        next = found;
        at = after;
        end = gap.index;
        break;
      }
      if (/\n[ \t]*\n/.test(gap[0]) && !/^[ \t]/.test(gap[0].slice(gap[0].lastIndexOf("\n") + 1))) {
        rest = words;
        end = gap.index;
        break;
      }
    }
    all.push(given(item, index, text.slice(from, end)));
    label = next;
  }
  return { all, note, rest };
}

/** The answer to a lone question, which needs no label: `b`, `b, but later`, `yes`. */
function lone(form: Form, text: string): Read | null {
  const [item] = form.items;
  const said = text.trim();
  if (!item || form.items.length !== 1 || !said) return null;
  const [head = "", ...more] = said.split(/\n[ \t]*\n/);
  const rest = more.join("\n\n");
  const number = item.options.findIndex((option) => option.key === head.replace(/[.!)]$/, ""));
  if (number >= 0 && /^\d/.test(head))
    return {
      all: [{ index: 0, answer: { kind: "option", index: number } as Answer }],
      note: undefined,
      rest,
    };
  const length = keysAt(item, head)?.length ?? WORD.exec(head)?.[0].length ?? 0;
  if (!length || !ENDS.test(head.slice(length))) return null;
  return { all: [given(item, 0, head)], note: undefined, rest };
}

/**
 * What `text` in the prompt answers of `held`'s round, or null for a message that is something else.
 * `isFilled`: the text started as the round's own reply, which says every answer there is, so one
 * taken out of it is taken back.
 */
export function readTyped(held: Held, text: string, isFilled = false): Typed | null {
  const { form } = held;
  if (!text.trim() || text.length > LONGEST) return null;
  const read = labelled(form, text) ?? lone(form, text);
  if (!read) return null;
  const base: Draft = isFilled ? { ...newDraft(form), step: held.draft.step } : held.draft;
  const answers = [...base.answers];
  const notes = [...base.notes];
  for (const { index, answer, note } of read.all) {
    if (answer || isFilled) answers[index] = answer;
    if (note !== undefined) notes[index] = note;
  }
  const draft = { ...base, answers, notes, note: read.note ?? base.note };
  const [only] = read.all;
  return {
    held: { ...held, draft },
    indices: read.all.map(({ index }) => index),
    rest: read.rest,
    isAsking:
      read.all.length === 1 &&
      only?.answer?.kind === "text" &&
      only.answer.text.endsWith("?") &&
      !only.note &&
      !read.rest,
  };
}

/** The message typed answers are sent as: the round's reply, with what followed them under it. */
export const typedReply = ({ held, rest }: Pick<Typed, "held" | "rest">) =>
  [reply(held.form, held.draft), rest].filter(Boolean).join("\n\n");

/** Whether `text` still opens with the reply a fill put there, and nothing was added to its answers. */
export const isAsFilled = (text: string, filled: string | null | undefined) =>
  !!filled && (text === filled || text === `${filled} ` || text.startsWith(`${filled}\n\n`));

/**
 * Whether `text` is the reply a fill put in the prompt, changed by hand: a line of it is still
 * there. Then it says every answer there is; typed anew, it adds to those on the cards.
 */
export const isEditOf = (text: string, filled: string | null | undefined) => {
  if (!filled) return false;
  const rows = new Set(text.split("\n"));
  return filled.split("\n").some((row) => row.trim() !== "" && rows.has(row));
};

/** How a question about a question names it. */
const nameOf = (item: FormItem) => (item.unlabelled ? "your question" : item.label);

/** A question back to the agent about one of its questions, as it is sent. */
export const aboutWords = (item: FormItem, text: string) => `About ${nameOf(item)}: ${text.trim()}`;

/** Whether a message only asks about the round, which stays open for its answers. */
export const isAbout = (held: Held, text: string) =>
  held.form.items.some((item) => text.startsWith(`About ${nameOf(item)}: `)) ||
  !!readTyped(held, text)?.isAsking;
