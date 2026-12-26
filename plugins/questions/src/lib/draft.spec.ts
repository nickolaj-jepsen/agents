import { describe, expect, it } from "vitest";
import {
  collectAnswers,
  DRAFT_ENTRY,
  draftFrom,
  isAnswered,
  isQuestionsDraft,
  questionKey,
  restoreDrafts,
  restorePendingDraft,
  valuesOf,
} from "./draft.ts";
import type { Question, QuestionsDraft } from "./types.ts";

const single: Question = {
  header: "Storage",
  question: "Where should sessions live?",
  options: [{ label: "SQLite" }, { label: "Postgres" }, { label: "Keyring" }],
};

const multi: Question = {
  header: "Retention",
  question: "What should be kept?",
  options: [{ label: "Transcript" }, { label: "Summary" }, { label: "Index" }],
  multiSelect: true,
};

describe("isAnswered and isQuestionsDraft", () => {
  it("recognizes picked options or non-blank write-in as answered", () => {
    expect(isAnswered({ picked: [], text: "" })).toBe(false);
    expect(isAnswered({ picked: [], text: "   \t " })).toBe(false);
    expect(isAnswered({ picked: [0], text: "" })).toBe(true);
    expect(isAnswered({ picked: [], text: "custom" })).toBe(true);
  });

  it("validates QuestionsDraft shape strictly", () => {
    expect(
      isQuestionsDraft({
        drafts: [{ picked: [0, 2], text: "" }],
        notes: ["hello"],
        tab: 0,
        row: 1,
        editing: "note",
      }),
    ).toBe(true);
    expect(
      isQuestionsDraft({
        drafts: [{ picked: [], text: "ok" }],
        notes: [""],
        tab: 0,
        row: 0,
      }),
    ).toBe(true);
    expect(isQuestionsDraft(null)).toBe(false);
    expect(isQuestionsDraft("draft")).toBe(false);
    expect(
      isQuestionsDraft({ drafts: [{ picked: [-1], text: "" }], notes: [""], tab: 0, row: 0 }),
    ).toBe(false);
    expect(
      isQuestionsDraft({ drafts: [{ picked: [1.5], text: "" }], notes: [""], tab: 0, row: 0 }),
    ).toBe(false);
    expect(isQuestionsDraft({ drafts: [null], notes: [""], tab: 0, row: 0 })).toBe(false);
    expect(
      isQuestionsDraft({
        drafts: [{ picked: [], text: "" }],
        notes: [""],
        tab: 0,
        row: 0,
        editing: "custom",
      }),
    ).toBe(false);
    expect(
      isQuestionsDraft({
        drafts: [{ picked: [], text: "" }],
        notes: [""],
        tab: -1,
        row: 0,
      }),
    ).toBe(false);
  });
});

describe("draftFrom", () => {
  it("enforces single-select mutual exclusion between picked option and write-in", () => {
    expect(draftFrom(single, ["Postgres"])).toEqual({ picked: [1], text: "" });
    expect(draftFrom(single, ["In memory"])).toEqual({ picked: [], text: "In memory" });
    // Mixed option + custom value: single-select keeps the picked option and clears text.
    expect(draftFrom(single, ["Postgres", "In memory"])).toEqual({ picked: [1], text: "" });
    // Multiple option labels: sorted, keeps only the first option.
    expect(draftFrom(single, ["Keyring", "SQLite"])).toEqual({ picked: [0], text: "" });
  });

  it("keeps deduplicated sorted picks alongside typed answers for multi-select", () => {
    expect(draftFrom(multi, ["Index", "Transcript", "Index", "Custom A", "Custom B"])).toEqual({
      picked: [0, 2],
      text: "Custom A, Custom B",
    });
  });
});

describe("restoreDrafts", () => {
  it("restores from previous answers and places cursor on the first answer", () => {
    const restored = restoreDrafts(
      [single, multi],
      [
        { header: single.header, question: single.question, values: ["In memory"], note: "Fast" },
        { header: multi.header, question: multi.question, values: ["Index", "Transcript"] },
      ],
    );
    expect(restored).toEqual({
      drafts: [
        { picked: [], text: "In memory" },
        { picked: [0, 2], text: "" },
      ],
      notes: ["Fast", ""],
      tab: 0,
      row: 3, // custom write-in row for single (3 options -> index 3)
      editing: undefined,
    });
  });

  it("sanitizes saved drafts: deduplicates, sorts, bounds, enforces single-select, and drops unknown fields", () => {
    const rawSaved = {
      drafts: [
        { picked: [2, 0, 2, 99], text: "", extra: "strip me" },
        { picked: [2, 1, 2, 7], text: "Extra", another: 123 },
      ],
      notes: ["n1", "n2"],
      tab: 1,
      row: 99,
      editing: "note" as const,
    } as unknown as QuestionsDraft;

    const restored = restoreDrafts([single, multi], [], rawSaved);
    expect(restored).toEqual({
      drafts: [
        { picked: [0], text: "" },
        { picked: [1, 2], text: "Extra" },
      ],
      notes: ["n1", "n2"],
      tab: 1,
      row: 4, // aligned to note row (3 options + custom = 4)
      editing: "note",
    });
    expect("extra" in restored.drafts[0]!).toBe(false);
    expect("another" in restored.drafts[1]!).toBe(false);
  });

  it("clears stale picks on single-select when saved draft has non-empty text", () => {
    const restored = restoreDrafts([single], [], {
      drafts: [{ picked: [1], text: "Write-in" }],
      notes: [""],
      tab: 0,
      row: 0,
      editing: "answer",
    });
    expect(restored.drafts[0]).toEqual({ picked: [], text: "Write-in" });
    expect(restored.row).toBe(3); // aligned to custom row
    expect(restored.editing).toBe("answer");
  });

  it("drops editing state when saved tab is the review tab", () => {
    const restored = restoreDrafts([single, multi], [], {
      drafts: [
        { picked: [0], text: "" },
        { picked: [1], text: "" },
      ],
      notes: ["", ""],
      tab: 2, // review tab
      row: 5,
      editing: "answer",
    });
    expect(restored.tab).toBe(2);
    expect(restored.row).toBe(0);
    expect(restored.editing).toBeUndefined();
  });

  it("falls back to previous answers when saved draft lengths do not match", () => {
    const restored = restoreDrafts(
      [single],
      [{ header: single.header, question: single.question, values: ["Postgres"] }],
      { drafts: [], notes: [], tab: 0, row: 0 },
    );
    expect(restored.drafts).toEqual([{ picked: [1], text: "" }]);
    expect(restored.row).toBe(1);
  });
});

describe("questionKey and restorePendingDraft", () => {
  it("normalizes property order and default multiSelect in questionKey", () => {
    const a: Question[] = [
      {
        header: "Storage",
        question: "Where?",
        options: [{ label: "SQLite", description: "Local" }, { label: "Postgres" }],
      },
    ];
    const b: Question[] = [
      {
        multiSelect: false,
        options: [{ description: "Local", label: "SQLite" }, { label: "Postgres" }],
        question: "Where?",
        header: "Storage",
      },
    ];
    const c: Question[] = [{ ...a[0]!, multiSelect: true }];
    expect(questionKey(a)).toBe(questionKey(b));
    expect(questionKey(a)).not.toBe(questionKey(c));
  });

  it("replays session branch entries to recover or clear the latest pending draft", () => {
    const draft1: QuestionsDraft = {
      drafts: [{ picked: [0], text: "" }],
      notes: [""],
      tab: 0,
      row: 0,
    };
    const draft2: QuestionsDraft = {
      drafts: [{ picked: [], text: "later" }],
      notes: ["note"],
      tab: 0,
      row: 2,
    };
    expect(
      restorePendingDraft([
        { type: "message", data: { key: "ignored" } },
        { type: "custom", customType: "other", data: { key: "ignored", draft: draft1 } },
        { type: "custom", customType: DRAFT_ENTRY, data: { key: "k1", draft: draft1 } },
        { type: "custom", customType: DRAFT_ENTRY, data: { key: "k2", draft: "corrupt" } },
        { type: "custom", customType: DRAFT_ENTRY, data: { key: "k2", draft: draft2 } },
      ]),
    ).toEqual({ key: "k2", draft: draft2 });

    expect(
      restorePendingDraft([
        { type: "custom", customType: DRAFT_ENTRY, data: { key: "k1", draft: draft1 } },
        { type: "custom", customType: DRAFT_ENTRY, data: null },
      ]),
    ).toBeNull();
  });
});

describe("valuesOf and collectAnswers", () => {
  it("emits picked option labels before trimmed write-in and ignores out-of-range indices", () => {
    expect(valuesOf(multi, { picked: [0, 99, 2], text: "  custom  " })).toEqual([
      "Transcript",
      "Index",
      "custom",
    ]);
    expect(valuesOf(multi, { picked: [], text: "   " })).toEqual([]);
  });

  it("collects only answered questions and attaches non-empty trimmed notes", () => {
    const answers = collectAnswers(
      [single, multi],
      [
        { picked: [], text: "   " },
        { picked: [1], text: "  extra " },
      ],
      ["ignored note on blank", "  keep this  "],
    );
    expect(answers).toEqual([
      {
        header: multi.header,
        question: multi.question,
        values: ["Summary", "extra"],
        note: "keep this",
      },
    ]);
  });
});
