import { describe, expect, it } from "vitest";
import {
  answerLines,
  formatResult,
  HEADER_MAX,
  LABEL_MAX,
  MAX_OPTIONS,
  MAX_QUESTIONS,
  validateQuestions,
  type Question,
} from "./types.ts";

const baseQuestion = (overrides: Partial<Question> = {}): Question => ({
  header: "Storage",
  question: "Where should sessions live?",
  options: [{ label: "SQLite" }, { label: "Postgres" }],
  ...overrides,
});

describe("validateQuestions", () => {
  it("accepts valid single-select and multi-select questions at the exact limits", () => {
    const questions: Question[] = Array.from({ length: MAX_QUESTIONS }, (_, i) => ({
      header: "h".repeat(HEADER_MAX),
      question: `Question ${i + 1}?`,
      options: Array.from({ length: MAX_OPTIONS }, (_, j) => ({
        label: "l".repeat(LABEL_MAX),
        ...(i === 0 ? { preview: `Option ${j}` } : {}),
      })),
      multiSelect: i > 0,
    }));
    expect(validateQuestions(questions)).toBeUndefined();
  });

  it("rejects empty and oversized question lists", () => {
    expect(validateQuestions([])).toBe("ask at least one question");
    const tooMany = Array.from({ length: MAX_QUESTIONS + 1 }, () => baseQuestion());
    expect(validateQuestions(tooMany)).toBe(`ask at most ${MAX_QUESTIONS} questions`);
  });

  it("reports every problem in one call instead of stopping at the first", () => {
    const problem = validateQuestions([
      {
        header: "x".repeat(HEADER_MAX + 1),
        question: "Too few options?",
        options: [{ label: "y".repeat(LABEL_MAX + 2) }],
      },
      {
        header: "Multi",
        question: "Previews on multi?",
        multiSelect: true,
        options: [
          { label: "One", preview: "```sql\nselect 1;\n```" },
          { label: "Two" },
          { label: "Three" },
          { label: "Four" },
          { label: "Five" },
        ],
      },
    ]);
    expect(problem).toBe(
      [
        `question 1: header is ${HEADER_MAX + 1} characters, the limit is ${HEADER_MAX}`,
        "question 1: give 2-4 options",
        `question 1, option 1: label is ${LABEL_MAX + 2} characters, the limit is ${LABEL_MAX}`,
        "question 2: give 2-4 options",
        "question 2, option 1: previews need a single-select question",
      ].join("; "),
    );
  });
});

describe("answerLines and formatResult", () => {
  it("formats answers with optional notes", () => {
    expect(answerLines([])).toEqual([]);
    expect(
      answerLines([
        { header: "Storage", question: "Where?", values: ["SQLite"] },
        {
          header: "Retention",
          question: "How much?",
          values: ["Transcript", "Custom"],
          note: "Check disk space",
        },
      ]),
    ).toEqual(["- Storage: SQLite", "- Retention: Transcript, Custom", "  note: Check disk space"]);
  });

  it("distinguishes interrupted, cancelled, and answered results", () => {
    expect(formatResult({ answers: [], cancelled: true, interrupted: true })).toContain(
      "interrupted",
    );
    expect(formatResult({ answers: [], cancelled: true })).toContain("cancelled");
    expect(
      formatResult({
        cancelled: false,
        answers: [{ header: "Storage", question: "Where?", values: ["SQLite"], note: "Local" }],
      }),
    ).toBe("The user answered:\n- Storage: SQLite\n  note: Local");
  });
});
