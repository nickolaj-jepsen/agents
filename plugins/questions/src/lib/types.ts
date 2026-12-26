/**
 * The questionnaire's contract with the model and dialog data types.
 * Kept apart from `pi.ts` so the limits the model is told about in the tool
 * schema and the ones enforced here are the same numbers.
 */

export const TOOL_NAME = "ask_user_question";

/** Limits, also stated to the model in the tool schema. */
export const MAX_QUESTIONS = 4;
export const MAX_OPTIONS = 4;
export const MIN_OPTIONS = 2;
export const HEADER_MAX = 16;
export const LABEL_MAX = 60;

/** The always-present row for an answer the options do not cover. */
export const TYPE_SOMETHING = "Type something.";

export interface QuestionOption {
  readonly label: string;
  readonly description?: string;
  /** Markdown shown beside the options while this one is highlighted. */
  readonly preview?: string;
}

export interface Question {
  readonly question: string;
  readonly header: string;
  readonly options: readonly QuestionOption[];
  readonly multiSelect?: boolean;
}

/** One answered question, flattened for the tool result. */
export interface QuestionAnswer {
  readonly header: string;
  readonly question: string;
  readonly values: readonly string[];
  /** What the user added beside the answer, when they did. */
  readonly note?: string;
}

export interface QuestionsResult {
  readonly answers: readonly QuestionAnswer[];
  readonly cancelled: boolean;
  /** Interrupted by the host, not a decision to discard the form. */
  readonly interrupted?: boolean;
}

export type ChoiceItem = { kind: "option"; index: number } | { kind: "custom" } | { kind: "note" };
export type Item = ChoiceItem | { kind: "review"; question: number };
export type Tab = { kind: "question"; index: number } | { kind: "review" };
export type EditField = "answer" | "note";

/** The options picked and any write-in (both can be set for a multi-select). */
export interface Draft {
  picked: number[];
  text: string;
}

/** Session-owned work, including text that has not been confirmed with Enter. */
export interface QuestionsDraft {
  drafts: Draft[];
  notes: string[];
  tab: number;
  row: number;
  editing?: EditField;
}

/**
 * Every reason a call cannot be rendered, in one message.
 *
 * All findings are reported at once: a model that has to fix a header and a
 * label should not need two round trips to hear about both.
 */
export function validateQuestions(questions: readonly Question[]): string | undefined {
  const problems: string[] = [];
  if (questions.length === 0) problems.push("ask at least one question");
  if (questions.length > MAX_QUESTIONS) problems.push(`ask at most ${MAX_QUESTIONS} questions`);
  questions.forEach((question, index) => {
    const at = `question ${index + 1}`;
    if (question.header.length > HEADER_MAX) {
      problems.push(
        `${at}: header is ${question.header.length} characters, the limit is ${HEADER_MAX}`,
      );
    }
    if (question.options.length < MIN_OPTIONS || question.options.length > MAX_OPTIONS) {
      problems.push(`${at}: give ${MIN_OPTIONS}-${MAX_OPTIONS} options`);
    }
    question.options.forEach((option, optionIndex) => {
      if (option.label.length > LABEL_MAX) {
        problems.push(
          `${at}, option ${optionIndex + 1}: label is ${option.label.length} characters, the limit is ${LABEL_MAX}`,
        );
      }
      if (option.preview !== undefined && question.multiSelect) {
        problems.push(`${at}, option ${optionIndex + 1}: previews need a single-select question`);
      }
    });
  });
  return problems.length > 0 ? problems.join("; ") : undefined;
}

/** One answer per line, with its note beneath, as every message about answers reads. */
export function answerLines(answers: readonly QuestionAnswer[]): string[] {
  const lines: string[] = [];
  for (const answer of answers) {
    lines.push(`- ${answer.header}: ${answer.values.join(", ")}`);
    if (answer.note) lines.push(`  note: ${answer.note}`);
  }
  return lines;
}

/** What the model sees: the answers as a list it can act on, or the refusal. */
export function formatResult(result: QuestionsResult): string {
  if (result.interrupted) {
    return "The questions were interrupted, not answered or declined. Do not treat this as a decision.";
  }
  if (result.cancelled) {
    return "The user cancelled the questions without answering. Do not treat this as a decision.";
  }
  return ["The user answered:", ...answerLines(result.answers)].join("\n");
}
