/** Pure dialog state, transitions, and semantic footer specification. */
import type { Button } from "@agents/kit-buttons/contract.ts";
import type { CloseAction } from "@agents/kit-frame/contract.ts";
import { collectAnswers, isAnswered, restoreDrafts } from "./draft.ts";
import type {
  ChoiceItem,
  Draft,
  EditField,
  Item,
  Question,
  QuestionAnswer,
  QuestionsDraft,
  QuestionsResult,
  Tab,
} from "./types.ts";

export interface DialogState {
  readonly questions: readonly Question[];
  readonly tabs: readonly Tab[];
  readonly drafts: readonly Draft[];
  readonly notes: readonly string[];
  readonly tab: number;
  readonly row: number;
  readonly editing: EditField | undefined;
  readonly warning: string | undefined;
  readonly confirming: boolean;
  readonly questionOffset: number;
  readonly previewOffset: number;
  readonly previewFor: number | undefined;
  readonly reviewOffset: number;
  readonly hoverTab: number | undefined;
  readonly hoverClose: CloseAction | undefined;
  readonly hoverReview: number | undefined;
  readonly hoverButton: number | undefined;
  readonly hoverRow: number | undefined;
}

export interface StateOutcome {
  readonly state: DialogState;
  readonly result?: QuestionsResult;
}

export type FooterIntent = "save" | "back" | "submit" | "continue" | "activate" | "note";

export interface FooterSpec {
  readonly buttons: Button[];
  readonly intents: FooterIntent[];
}

export interface FooterScrollInfo {
  readonly previewMax: number;
  readonly questionMaxOffset: number;
}

/** Build the dialog's tabs: one per question, plus Review when there is more than one. */
export function tabsOf(questions: readonly Question[]): Tab[] {
  const tabs: Tab[] = questions.map((_, index) => ({ kind: "question", index }));
  // The review step earns its rows only when there is more than one answer to check.
  if (questions.length > 1) tabs.push({ kind: "review" });
  return tabs;
}

/** Interactive rows on a question tab: options, the custom write-in, and the note. */
export function itemsOf(question: Question | undefined): ChoiceItem[] {
  if (!question) return [];
  const items: ChoiceItem[] = question.options.map((_, index) => ({ kind: "option", index }));
  items.push({ kind: "custom" });
  items.push({ kind: "note" });
  return items;
}

/** Return to the answer already given, or start on the first option. */
export function firstChoice(question: Question | undefined, draft: Draft | undefined): number {
  if (!question) return 0;
  return draft?.picked[0] ?? (draft?.text.trim() ? question.options.length : 0);
}

/** Two items are the same target when they name the same thing. */
export function sameItem(left: ChoiceItem, right: Item): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "option" && right.kind === "option") return left.index === right.index;
  return true;
}

export function headerOf(question: Question): string {
  return question.header.trim() || "Question";
}

export function currentTab(state: DialogState): Tab {
  return state.tabs[state.tab] ?? state.tabs[0]!;
}

export function currentQuestionIndex(state: DialogState): number | undefined {
  const tab = currentTab(state);
  return tab.kind === "question" ? tab.index : undefined;
}

export function currentQuestion(state: DialogState): Question | undefined {
  const index = currentQuestionIndex(state);
  return index === undefined ? undefined : state.questions[index];
}

export function createDialogState(
  questions: readonly Question[],
  previous: readonly QuestionAnswer[] = [],
  saved?: QuestionsDraft,
): DialogState {
  const restored = restoreDrafts(questions, previous, saved);
  return {
    questions,
    tabs: tabsOf(questions),
    drafts: restored.drafts,
    notes: restored.notes,
    tab: restored.tab,
    row: restored.row,
    editing: restored.editing,
    warning: undefined,
    confirming: false,
    questionOffset: 0,
    previewOffset: 0,
    previewFor: undefined,
    reviewOffset: 0,
    hoverTab: undefined,
    hoverClose: undefined,
    hoverReview: undefined,
    hoverButton: undefined,
    hoverRow: undefined,
  };
}

export function snapshotOf(state: DialogState): QuestionsDraft {
  return {
    drafts: state.drafts.map((draft) => ({ picked: [...draft.picked], text: draft.text })),
    notes: [...state.notes],
    tab: state.tab,
    row: state.row,
    ...(state.editing ? { editing: state.editing } : {}),
  };
}

export function clampOffset(offset: number, step: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(max, offset + step));
}

export function clearHover(state: DialogState): { state: DialogState; changed: boolean } {
  const changed =
    state.hoverTab !== undefined ||
    state.hoverReview !== undefined ||
    state.hoverButton !== undefined ||
    state.hoverRow !== undefined ||
    state.hoverClose !== undefined;
  if (!changed) return { state, changed: false };
  return {
    state: {
      ...state,
      hoverTab: undefined,
      hoverClose: undefined,
      hoverReview: undefined,
      hoverButton: undefined,
      hoverRow: undefined,
    },
    changed: true,
  };
}

export function moveRow(state: DialogState, step: number, reviewMaxOffset = 0): DialogState {
  if (state.editing) return state;
  if (currentTab(state).kind === "review") {
    const next = clampOffset(state.reviewOffset, step, reviewMaxOffset);
    return next === state.reviewOffset ? state : { ...state, reviewOffset: next };
  }
  const items = itemsOf(currentQuestion(state));
  if (items.length === 0) return state;
  const row = (state.row + (step % items.length) + items.length) % items.length;
  return { ...state, row, warning: undefined };
}

export function goTab(state: DialogState, tab: number): DialogState {
  const clampedTab = Math.max(0, Math.min(tab, Math.max(0, state.tabs.length - 1)));
  const nextTab = state.tabs[clampedTab];
  const question = nextTab?.kind === "question" ? state.questions[nextTab.index] : undefined;
  const draft = nextTab?.kind === "question" ? state.drafts[nextTab.index] : undefined;
  return {
    ...clearHover(state).state,
    questionOffset: 0,
    previewOffset: 0,
    previewFor: undefined,
    reviewOffset: 0,
    tab: clampedTab,
    row: firstChoice(question, draft),
    editing: undefined,
    warning: undefined,
  };
}

export function cycleTab(state: DialogState, step: number): DialogState {
  if (state.tabs.length < 2) return state;
  return goTab(state, (state.tab + step + state.tabs.length) % state.tabs.length);
}

export function startEditing(state: DialogState, field: EditField): DialogState {
  const index = currentQuestionIndex(state);
  if (index === undefined) return state;
  if (state.editing === field) return state;
  const row = itemsOf(state.questions[index]).findIndex(
    (item) => item.kind === (field === "note" ? "note" : "custom"),
  );
  return {
    ...state,
    editing: field,
    row,
    warning: undefined,
  };
}

export function stopEditing(state: DialogState): DialogState {
  return {
    ...state,
    editing: undefined,
    warning: undefined,
  };
}

export function saveWriteIn(state: DialogState, index: number, text: string): DialogState {
  const draft = state.drafts[index];
  const question = state.questions[index];
  if (!draft || !question) return state;
  const nextDraft: Draft = {
    picked: !text.trim() || question.multiSelect ? draft.picked : [],
    text,
  };
  const drafts = state.drafts.map((entry, i) => (i === index ? nextDraft : entry));
  return { ...state, drafts };
}

export function saveNote(state: DialogState, index: number, text: string): DialogState {
  if (index < 0 || index >= state.notes.length) return state;
  const notes = state.notes.map((entry, i) => (i === index ? text : entry));
  return { ...state, notes };
}

/**
 * Save the active text field and, for a single-select answer, advance.
 * A note saves in place without leaving the tab.
 */
export function commitText(state: DialogState, rawText: string): StateOutcome {
  const index = currentQuestionIndex(state);
  if (index === undefined || !state.editing) return { state };
  const text = rawText.trim();
  if (state.editing === "note") {
    return {
      state: {
        ...saveNote(state, index, text),
        editing: undefined,
        warning: undefined,
      },
    };
  }
  if (!text) {
    return {
      state: {
        ...state,
        warning: "Type an answer, or press esc to go back",
      },
    };
  }
  const keepPicks = state.questions[index]?.multiSelect === true;
  const saved: DialogState = {
    ...saveWriteIn(state, index, text),
    editing: undefined,
  };
  if (keepPicks) {
    return { state: { ...saved, warning: undefined } };
  }
  return advanceOrSubmit(saved);
}

/** Take an option: a single-select answer advances, a multi-select one toggles. */
export function chooseOption(state: DialogState, optionIndex: number): StateOutcome {
  const at = currentQuestionIndex(state);
  const question = currentQuestion(state);
  if (!question || at === undefined) return { state };
  const draft = state.drafts[at]!;
  if (question.multiSelect) {
    const picked = draft.picked.includes(optionIndex)
      ? draft.picked.filter((candidate) => candidate !== optionIndex)
      : [...draft.picked, optionIndex].sort((left, right) => left - right);
    const drafts = state.drafts.map((entry, i) =>
      i === at ? { picked, text: draft.text } : entry,
    );
    return { state: { ...state, drafts, warning: undefined } };
  }
  const drafts = state.drafts.map((entry, i) =>
    i === at ? { picked: [optionIndex], text: "" } : entry,
  );
  return advanceOrSubmit({ ...state, drafts });
}

/** Move on to the next unanswered question, review, or submit a single question. */
export function advanceOrSubmit(state: DialogState): StateOutcome {
  const cleared: DialogState = { ...state, warning: undefined };
  if (cleared.tabs.length === 1) return trySubmit(cleared);
  const open = cleared.drafts.findIndex((draft) => !isAnswered(draft));
  return { state: goTab(cleared, open >= 0 ? open : cleared.tabs.length - 1) };
}

export function trySubmit(state: DialogState): StateOutcome {
  const open = state.drafts.findIndex((draft) => !isAnswered(draft));
  if (open >= 0) {
    return {
      state: {
        ...goTab(state, open),
        warning: `Answer question ${open + 1} first`,
      },
    };
  }
  return {
    state,
    result: {
      answers: collectAnswers(state.questions, state.drafts, state.notes),
      cancelled: false,
    },
  };
}

export function submitMultiSelect(state: DialogState): StateOutcome {
  const index = currentQuestionIndex(state);
  const question = currentQuestion(state);
  if (index === undefined || !question?.multiSelect) return { state };
  if (!isAnswered(state.drafts[index]!)) {
    return {
      state: {
        ...state,
        warning: "Pick an option or write an answer first",
      },
    };
  }
  return advanceOrSubmit(state);
}

export function askCancel(state: DialogState): DialogState {
  const next = state.editing ? stopEditing(state) : state;
  return {
    ...clearHover(next).state,
    confirming: true,
    warning: undefined,
  };
}

export function clearConfirming(state: DialogState): DialogState {
  return state.confirming ? { ...state, confirming: false } : state;
}

/** The action a row performs, whichever way it was reached. */
export function activateItem(state: DialogState, item: Item): StateOutcome {
  const targetField = item.kind === "custom" ? "answer" : item.kind;
  const next =
    state.editing !== undefined && state.editing !== targetField ? stopEditing(state) : state;
  switch (item.kind) {
    case "option":
      return chooseOption(next, item.index);
    case "custom":
      return { state: startEditing(next, "answer") };
    case "note":
      return { state: startEditing(next, "note") };
    case "review":
      return { state: goTab(next, item.question) };
  }
}

/** The footer's buttons and typed intents, or `undefined` while confirming discard. */
export function footerSpec(state: DialogState, scroll: FooterScrollInfo): FooterSpec | undefined {
  if (state.confirming) return undefined;
  const buttons: Button[] = [];
  const intents: FooterIntent[] = [];
  const action = (label: string, hotkey: string, intent: FooterIntent, isLit = false): void => {
    intents.push(intent);
    buttons.push({ label, hotkey, isLit, hit: `key:${intents.length - 1}` });
  };
  if (state.editing) {
    action("Save", "enter", "save", true);
    action("Back", "esc", "back");
    return { buttons, intents };
  }
  if (currentTab(state).kind === "review") {
    const ready = state.drafts.every(isAnswered);
    action(ready ? "Send" : "Answer first", "enter", "submit", ready);
    return { buttons, intents };
  }
  const question = currentQuestion(state);
  const index = currentQuestionIndex(state);
  const option = itemsOf(question)[state.row]?.kind === "option";
  if (question?.multiSelect && index !== undefined) {
    action(
      state.tabs.length === 1 ? "Send" : "Continue",
      "s",
      "continue",
      isAnswered(state.drafts[index]!),
    );
  } else {
    action(option ? "Choose" : "Edit", "enter", "activate", true);
  }
  action("Note", "n", "note");
  if (scroll.previewMax > 0) buttons.push({ hotkey: "⇧↑↓", label: "preview" });
  if (scroll.questionMaxOffset > 0) buttons.push({ hotkey: "⇧←→", label: "question" });
  if (question?.multiSelect && option) buttons.push({ hotkey: "space", label: "toggle" });
  return { buttons, intents };
}
