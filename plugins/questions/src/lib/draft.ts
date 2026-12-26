/** Pure draft validation, persistence keying, restoration, and answer collection. */
import type { Draft, EditField, Question, QuestionAnswer, QuestionsDraft } from "./types.ts";

export const DRAFT_ENTRY = "questions-draft";

export interface PendingDraft {
  key: string;
  draft: QuestionsDraft;
}

export interface SessionBranchEntry {
  type?: string;
  customType?: string;
  data?: unknown;
}

export interface RestoredDrafts {
  drafts: Draft[];
  notes: string[];
  tab: number;
  row: number;
  editing: EditField | undefined;
}

export const isAnswered = (draft: Draft): boolean =>
  draft.picked.length > 0 || draft.text.trim() !== "";

/** Ignore incompatible session records rather than letting them break the terminal renderer. */
export function isQuestionsDraft(value: unknown): value is QuestionsDraft {
  if (!value || typeof value !== "object") return false;
  const { drafts, notes, tab, row, editing } = value as Partial<QuestionsDraft>;
  return (
    Array.isArray(drafts) &&
    drafts.every(
      (draft) =>
        Boolean(draft) &&
        typeof draft === "object" &&
        Array.isArray(draft.picked) &&
        draft.picked.every((index: unknown) => Number.isInteger(index) && (index as number) >= 0) &&
        typeof draft.text === "string",
    ) &&
    Array.isArray(notes) &&
    notes.every((note) => typeof note === "string") &&
    Number.isInteger(tab) &&
    (tab as number) >= 0 &&
    Number.isInteger(row) &&
    (row as number) >= 0 &&
    (editing === undefined || editing === "answer" || editing === "note")
  );
}

/**
 * A previous round's answer as a draft: options it names are picked, anything
 * else is what the user typed, which is where those answers came from.
 *
 * Single-select enforces mutual exclusion between a picked option and a write-in.
 */
export function draftFrom(question: Question, values: readonly string[]): Draft {
  const picked: number[] = [];
  const typed: string[] = [];
  for (const value of values) {
    const index = question.options.findIndex((option) => option.label === value);
    if (index >= 0) picked.push(index);
    else typed.push(value);
  }
  const sorted = [...new Set(picked)].sort((left, right) => left - right);
  if (question.multiSelect) {
    return { picked: sorted, text: typed.join(", ") };
  }
  if (sorted.length > 0) {
    return { picked: [sorted[0]!], text: "" };
  }
  return { picked: [], text: typed.join(", ") };
}

/**
 * Build initial drafts, notes, tab, row, and edit state from previous answers and
 * an optional saved session draft. Deduplicates, sorts, bounds, and drops unknown fields.
 */
export function restoreDrafts(
  questions: readonly Question[],
  previous: readonly QuestionAnswer[] = [],
  saved?: QuestionsDraft,
): RestoredDrafts {
  const tabCount = questions.length > 1 ? questions.length + 1 : questions.length;
  if (
    isQuestionsDraft(saved) &&
    saved.drafts.length === questions.length &&
    saved.notes.length === questions.length
  ) {
    const drafts = saved.drafts.map((draft, index): Draft => {
      const question = questions[index]!;
      const valid = [
        ...new Set(
          draft.picked.filter((picked) => picked >= 0 && picked < question.options.length),
        ),
      ].sort((left, right) => left - right);
      const picked = question.multiSelect
        ? valid
        : draft.text.trim() !== ""
          ? []
          : valid.slice(0, 1);
      return { picked, text: draft.text };
    });
    const notes = [...saved.notes];
    const tab = Math.max(0, Math.min(saved.tab, Math.max(0, tabCount - 1)));
    const question = tab < questions.length ? questions[tab] : undefined;
    const editing = question ? saved.editing : undefined;
    let row = 0;
    if (question) {
      if (editing === "answer") row = question.options.length;
      else if (editing === "note") row = question.options.length + 1;
      else row = Math.max(0, Math.min(saved.row, question.options.length + 1));
    }
    return { drafts, notes, tab, row, editing };
  }

  // A round answers its questions in order and skips the ones left blank, so
  // the header and the question text together are what pair them back up.
  const was = (question: Question) =>
    previous.find(
      (answer) => answer.header === question.header && answer.question === question.question,
    );
  const drafts = questions.map((question) => {
    const answer = was(question);
    return answer ? draftFrom(question, answer.values) : { picked: [], text: "" };
  });
  const notes = questions.map((question) => was(question)?.note ?? "");
  const firstQuestion = questions[0];
  const firstDraft = drafts[0];
  const row = firstQuestion
    ? (firstDraft?.picked[0] ?? (firstDraft?.text.trim() ? firstQuestion.options.length : 0))
    : 0;
  return { drafts, notes, tab: 0, row, editing: undefined };
}

/**
 * Stable identity for a questionnaire across retries.
 * Property order in model-authored JSON is not part of a questionnaire's identity.
 */
export function questionKey(questions: readonly Question[]): string {
  return JSON.stringify(
    questions.map(({ header, question, options, multiSelect }) => ({
      header,
      question,
      multiSelect: multiSelect ?? false,
      options: options.map(({ label, description, preview }) => ({
        label,
        description,
        preview,
      })),
    })),
  );
}

/** Recover the latest pending draft from a session branch's custom entries. */
export function restorePendingDraft(entries: readonly SessionBranchEntry[]): PendingDraft | null {
  let pending: PendingDraft | null = null;
  for (const entry of entries) {
    if (entry.type !== "custom" || entry.customType !== DRAFT_ENTRY) continue;
    const data = entry.data as Partial<PendingDraft> | null;
    if (data === null) pending = null;
    else if (typeof data?.key === "string" && isQuestionsDraft(data.draft)) {
      pending = { key: data.key, draft: data.draft };
    }
  }
  return pending;
}

/** The answers one question contributes, options first and a typed one last. */
export function valuesOf(question: Question, draft: Draft): string[] {
  const text = draft.text.trim();
  return [
    ...draft.picked.flatMap((picked) => {
      const option = question.options[picked];
      return option ? [option.label] : [];
    }),
    ...(text ? [text] : []),
  ];
}

/** Flatten all answered questions with trimmed notes for the tool result. */
export function collectAnswers(
  questions: readonly Question[],
  drafts: readonly Draft[],
  notes: readonly string[],
): QuestionAnswer[] {
  const answers: QuestionAnswer[] = [];
  questions.forEach((question, index) => {
    const draft = drafts[index];
    if (!draft) return;
    const values = valuesOf(question, draft);
    if (values.length > 0) {
      const note = notes[index]?.trim() ?? "";
      answers.push({
        header: question.header,
        question: question.question,
        values,
        ...(note ? { note } : {}),
      });
    }
  });
  return answers;
}
