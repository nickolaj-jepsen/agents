import { describe, expect, it } from "vitest";
import {
  activateItem,
  askCancel,
  chooseOption,
  clampOffset,
  clearConfirming,
  clearHover,
  commitText,
  createDialogState,
  cycleTab,
  firstChoice,
  footerSpec,
  goTab,
  headerOf,
  itemsOf,
  moveRow,
  sameItem,
  saveWriteIn,
  snapshotOf,
  startEditing,
  stopEditing,
  submitMultiSelect,
  tabsOf,
  trySubmit,
} from "./state.ts";
import type { Question } from "./types.ts";

const single: Question = {
  header: "Storage",
  question: "Where should sessions live?",
  options: [{ label: "SQLite" }, { label: "Postgres" }],
};

const multi: Question = {
  header: "Retention",
  question: "What should be kept?",
  options: [{ label: "Transcript" }, { label: "Summary" }],
  multiSelect: true,
};

describe("structural helpers", () => {
  it("adds a review tab only when there are multiple questions", () => {
    expect(tabsOf([single])).toEqual([{ kind: "question", index: 0 }]);
    expect(tabsOf([single, multi])).toEqual([
      { kind: "question", index: 0 },
      { kind: "question", index: 1 },
      { kind: "review" },
    ]);
  });

  it("builds items, computes firstChoice, compares items, and formats headers", () => {
    expect(itemsOf(undefined)).toEqual([]);
    expect(itemsOf(single)).toEqual([
      { kind: "option", index: 0 },
      { kind: "option", index: 1 },
      { kind: "custom" },
      { kind: "note" },
    ]);
    expect(firstChoice(single, { picked: [1], text: "" })).toBe(1);
    expect(firstChoice(single, { picked: [], text: "typed" })).toBe(2);
    expect(firstChoice(single, { picked: [], text: "  " })).toBe(0);
    expect(sameItem({ kind: "option", index: 1 }, { kind: "option", index: 1 })).toBe(true);
    expect(sameItem({ kind: "option", index: 1 }, { kind: "option", index: 0 })).toBe(false);
    expect(sameItem({ kind: "custom" }, { kind: "custom" })).toBe(true);
    expect(sameItem({ kind: "note" }, { kind: "review", question: 0 })).toBe(false);
    expect(headerOf({ ...single, header: "   " })).toBe("Question");
    expect(headerOf(single)).toBe("Storage");
    expect(clampOffset(2, 3, 4)).toBe(4);
    expect(clampOffset(2, -5, 4)).toBe(0);
    expect(clampOffset(2, 1, 0)).toBe(0);
  });
});

describe("navigation and hover state", () => {
  it("wraps row movement on question tabs, ignores it while editing, and scrolls on review", () => {
    let state = createDialogState([single, multi]);
    state = { ...state, warning: "old warning" };
    state = moveRow(state, -1);
    expect(state.row).toBe(3); // wrapped to note
    expect(state.warning).toBeUndefined();

    const editing = startEditing(state, "answer");
    expect(moveRow(editing, 1)).toBe(editing);

    let review = goTab(state, 2);
    review = moveRow(review, 2, 5);
    expect(review.reviewOffset).toBe(2);
    expect(moveRow(review, -5, 5).reviewOffset).toBe(0);
  });

  it("cycles tabs and resets scroll offsets, hover, editing, and warnings", () => {
    let state = createDialogState([single, multi]);
    state = {
      ...startEditing(state, "note"),
      questionOffset: 3,
      previewOffset: 2,
      previewFor: 0,
      hoverTab: 1,
      warning: "warn",
    };
    const next = cycleTab(state, 1);
    expect(next.tab).toBe(1);
    expect(next.editing).toBeUndefined();
    expect(next.questionOffset).toBe(0);
    expect(next.previewOffset).toBe(0);
    expect(next.previewFor).toBeUndefined();
    expect(next.hoverTab).toBeUndefined();
    expect(next.warning).toBeUndefined();

    expect(cycleTab(next, -1).tab).toBe(0);
    expect(cycleTab(next, 2).tab).toBe(0); // wraps across review (2) -> 0

    const singleTab = createDialogState([single]);
    expect(cycleTab(singleTab, 1)).toBe(singleTab);
  });

  it("clears hover and confirmation cleanly", () => {
    const initial = createDialogState([single]);
    expect(clearHover(initial)).toEqual({ state: initial, changed: false });
    const hovered = { ...initial, hoverRow: 1, hoverClose: "close" as const };
    const cleared = clearHover(hovered);
    expect(cleared.changed).toBe(true);
    expect(cleared.state.hoverRow).toBeUndefined();
    expect(cleared.state.hoverClose).toBeUndefined();

    const confirming = askCancel({ ...startEditing(hovered, "answer"), warning: "oops" });
    expect(confirming.confirming).toBe(true);
    expect(confirming.editing).toBeUndefined();
    expect(confirming.hoverRow).toBeUndefined();
    expect(confirming.warning).toBeUndefined();
    expect(clearConfirming(confirming).confirming).toBe(false);
  });
});

describe("answering, editing, and submitting", () => {
  it("submits immediately when answering the only single-select question", () => {
    const state = createDialogState([single]);
    const outcome = chooseOption(state, 1);
    expect(outcome.result).toEqual({
      cancelled: false,
      answers: [{ header: "Storage", question: single.question, values: ["Postgres"] }],
    });
  });

  it("advances to the next open question, then to review, and submits all answers", () => {
    let state = createDialogState([single, multi]);
    state = chooseOption(state, 0).state;
    expect(state.tab).toBe(1); // moved to multi

    // Multi-select toggles options and keeps write-in text.
    state = chooseOption(state, 1).state;
    state = chooseOption(state, 0).state;
    expect(state.drafts[1]?.picked).toEqual([0, 1]);
    state = chooseOption(state, 0).state;
    expect(state.drafts[1]?.picked).toEqual([1]);

    // Add write-in and note on multi-select.
    state = startEditing(state, "answer");
    state = commitText(state, "  Custom retention  ").state;
    expect(state.editing).toBeUndefined();
    expect(state.drafts[1]).toEqual({ picked: [1], text: "Custom retention" });
    expect(state.tab).toBe(1); // stays on multi-select tab

    state = startEditing(state, "note");
    state = commitText(state, "  Check backups  ").state;
    expect(state.notes[1]).toBe("Check backups");
    expect(state.tab).toBe(1);

    state = submitMultiSelect(state).state;
    expect(state.tab).toBe(2); // review tab

    const done = trySubmit(state);
    expect(done.result).toEqual({
      cancelled: false,
      answers: [
        { header: "Storage", question: single.question, values: ["SQLite"] },
        {
          header: "Retention",
          question: multi.question,
          values: ["Summary", "Custom retention"],
          note: "Check backups",
        },
      ],
    });
  });

  it("warns on empty write-in, unanswered multi-select continue, and incomplete submit", () => {
    let state = createDialogState([single, multi]);
    state = startEditing(state, "answer");
    const emptyCommit = commitText(state, "   ");
    expect(emptyCommit.state.editing).toBe("answer");
    expect(emptyCommit.state.warning).toBe("Type an answer, or press esc to go back");

    const multiTab = goTab(stopEditing(state), 1);
    const emptyMulti = submitMultiSelect(multiTab);
    expect(emptyMulti.state.warning).toBe("Pick an option or write an answer first");

    const review = goTab(state, 2);
    const incomplete = trySubmit(review);
    expect(incomplete.result).toBeUndefined();
    expect(incomplete.state.tab).toBe(0);
    expect(incomplete.state.warning).toBe("Answer question 1 first");
  });

  it("preserves single-select picked option when write-in is whitespace and clears it when non-empty", () => {
    let state = createDialogState([single, multi]);
    state = chooseOption(state, 1).state;
    state = goTab(state, 0);
    expect(saveWriteIn(state, 0, "   ").drafts[0]).toEqual({ picked: [1], text: "   " });
    expect(saveWriteIn(state, 0, "Custom").drafts[0]).toEqual({ picked: [], text: "Custom" });
  });

  it("keeps active answer editor open when activateItem targets custom", () => {
    const editingAnswer = startEditing(createDialogState([single, multi]), "answer");
    const same = activateItem(editingAnswer, { kind: "custom" });
    expect(same.state.editing).toBe("answer");
    expect(same.state.row).toBe(2);

    const switchedToNote = activateItem(editingAnswer, { kind: "note" });
    expect(switchedToNote.state.editing).toBe("note");
    expect(switchedToNote.state.row).toBe(3);

    const switchedToOption = activateItem(editingAnswer, { kind: "option", index: 0 });
    expect(switchedToOption.state.editing).toBeUndefined();
    expect(switchedToOption.state.tab).toBe(1);
    expect(switchedToOption.state.drafts[0]?.picked).toEqual([0]);
  });

  it("returns deep-copied snapshots isolated from subsequent state updates", () => {
    const state = createDialogState([multi]);
    const snap = snapshotOf(state);
    snap.drafts[0]!.picked.push(0);
    snap.notes[0] = "mutated";
    expect(state.drafts[0]!.picked).toEqual([]);
    expect(state.notes[0]).toBe("");
  });
});

describe("footerSpec", () => {
  it("returns semantic buttons and intents across confirming, editing, review, single, and multi modes", () => {
    const base = createDialogState([single, multi]);
    expect(footerSpec(askCancel(base), { previewMax: 0, questionMaxOffset: 0 })).toBeUndefined();

    const editing = footerSpec(startEditing(base, "answer"), {
      previewMax: 5,
      questionMaxOffset: 3,
    });
    expect(editing?.intents).toEqual(["save", "back"]);
    expect(editing?.buttons.map((b) => [b.label, b.hotkey, b.isLit])).toEqual([
      ["Save", "enter", true],
      ["Back", "esc", false],
    ]);

    const reviewIncomplete = footerSpec(goTab(base, 2), { previewMax: 0, questionMaxOffset: 0 });
    expect(reviewIncomplete?.intents).toEqual(["submit"]);
    expect(reviewIncomplete?.buttons[0]).toMatchObject({
      label: "Answer first",
      hotkey: "enter",
      isLit: false,
    });

    const answeredAll = chooseOption(chooseOption(base, 0).state, 0).state;
    const reviewReady = footerSpec(goTab(answeredAll, 2), {
      previewMax: 0,
      questionMaxOffset: 0,
    });
    expect(reviewReady?.buttons[0]).toMatchObject({
      label: "Send",
      hotkey: "enter",
      isLit: true,
    });

    const singleWithScroll = footerSpec(base, { previewMax: 4, questionMaxOffset: 2 });
    expect(singleWithScroll?.intents).toEqual(["activate", "note"]);
    expect(singleWithScroll?.buttons.map((b) => b.label)).toEqual([
      "Choose",
      "Note",
      "preview",
      "question",
    ]);

    const onCustom = footerSpec({ ...base, row: 2 }, { previewMax: 0, questionMaxOffset: 0 });
    expect(onCustom?.buttons[0]?.label).toBe("Edit");

    const multiUnanswered = footerSpec(goTab(base, 1), { previewMax: 0, questionMaxOffset: 0 });
    expect(multiUnanswered?.intents).toEqual(["continue", "note"]);
    expect(multiUnanswered?.buttons[0]).toMatchObject({
      label: "Continue",
      hotkey: "s",
      isLit: false,
    });
    expect(multiUnanswered?.buttons.at(-1)).toEqual({ hotkey: "space", label: "toggle" });

    const singleMultiTab = createDialogState([multi]);
    const singleMultiSpec = footerSpec(chooseOption(singleMultiTab, 0).state, {
      previewMax: 0,
      questionMaxOffset: 0,
    });
    expect(singleMultiSpec?.buttons[0]).toMatchObject({
      label: "Send",
      hotkey: "s",
      isLit: true,
    });
  });
});
