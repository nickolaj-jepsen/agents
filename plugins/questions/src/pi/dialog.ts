import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  type Focusable,
  Input,
  Key,
  matchesKey,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { closeOf } from "@agents/kit-frame/contract.ts";
import { cellAt, type Cell } from "@agents/kit-core/paint/pi.ts";
import { resolveKey, type KeyEvent } from "../lib/keys.ts";
import {
  bodyCoords,
  captionHitStep,
  editInputX,
  footerHitIndex,
  hitAt,
  wheelTarget,
  type HitEntry,
  type PreviewBounds,
  type RowRange,
} from "../lib/layout.ts";
import {
  activateItem,
  askCancel,
  chooseOption,
  clampOffset,
  clearConfirming,
  clearHover,
  commitText,
  createDialogState,
  currentQuestion,
  currentQuestionIndex,
  currentTab,
  cycleTab,
  goTab,
  itemsOf,
  moveRow,
  sameItem,
  saveNote,
  saveWriteIn,
  snapshotOf,
  startEditing,
  stopEditing,
  submitMultiSelect,
  trySubmit,
  type DialogState,
  type FooterIntent,
  type StateOutcome,
} from "../lib/state.ts";
import type {
  EditField,
  Item,
  Question,
  QuestionAnswer,
  QuestionsDraft,
  QuestionsResult,
} from "../lib/types.ts";
import { renderDialog, type RenderedFooter } from "./render.ts";

export { isQuestionsDraft } from "../lib/draft.ts";
export type { QuestionsDraft } from "../lib/types.ts";

function parseKey(data: string): KeyEvent {
  if (matchesKey(data, "ctrl+c")) return { kind: "named", key: "ctrl+c" };
  if (matchesKey(data, Key.escape)) return { kind: "named", key: "escape" };
  if (matchesKey(data, Key.enter)) return { kind: "named", key: "enter" };
  if (matchesKey(data, Key.tab)) return { kind: "named", key: "tab" };
  if (matchesKey(data, Key.shift("tab"))) return { kind: "named", key: "shift+tab" };
  if (matchesKey(data, Key.up)) return { kind: "named", key: "up" };
  if (matchesKey(data, Key.down)) return { kind: "named", key: "down" };
  if (matchesKey(data, Key.left)) return { kind: "named", key: "left" };
  if (matchesKey(data, Key.right)) return { kind: "named", key: "right" };
  if (matchesKey(data, Key.shift("up"))) return { kind: "named", key: "shift+up" };
  if (matchesKey(data, Key.shift("down"))) return { kind: "named", key: "shift+down" };
  if (matchesKey(data, Key.shift("left"))) return { kind: "named", key: "shift+left" };
  if (matchesKey(data, Key.shift("right"))) return { kind: "named", key: "shift+right" };
  return { kind: "raw", data };
}

export class QuestionsDialog implements Component, Focusable {
  private state: DialogState;
  /** The answer field and the note field, each with its own cursor, undo and paste. */
  private readonly input: Input;
  private readonly noteInput: Input;
  private questionMaxOffset = 0;
  private questionRows: RowRange = { start: 0, end: 0 };
  private previewMax = 0;
  private previewCells: PreviewBounds | undefined;
  private reviewMaxOffset = 0;
  private closed = false;
  private isFocused = false;
  private hits = new Map<number, HitEntry>();
  private captionCells: Cell[] = [];
  private footer?: RenderedFooter;

  constructor(
    private readonly tui: TUI,
    private readonly theme: Theme,
    questions: readonly Question[],
    private readonly done: (result: QuestionsResult) => void,
    /** Answers from an earlier round, preselected so re-answering starts from them. */
    previous: readonly QuestionAnswer[] = [],
    saved?: QuestionsDraft,
  ) {
    this.state = createDialogState(questions, previous, saved);
    this.input = new Input({ prompt: "", placeholder: "Your answer" });
    this.noteInput = new Input({ prompt: "", placeholder: "Your note" });
    if (this.state.editing) {
      const index = currentQuestionIndex(this.state);
      if (index !== undefined) this.syncEditInput(this.state.editing, index);
    }
  }

  snapshot(): QuestionsDraft {
    this.keepDraft();
    return snapshotOf(this.state);
  }

  /** Inline rather than an overlay: the transcript stays readable behind it. */
  get focused(): boolean {
    return this.isFocused;
  }

  set focused(value: boolean) {
    this.isFocused = value;
    this.syncFocus();
  }

  invalidate(): void {}

  private get editingInput(): Input {
    return this.state.editing === "note" ? this.noteInput : this.input;
  }

  private syncFocus(): void {
    this.input.focused = this.isFocused && this.state.editing === "answer";
    this.noteInput.focused = this.isFocused && this.state.editing === "note";
  }

  private syncEditInput(field: EditField, index: number): void {
    this.syncFocus();
    const fieldInput = field === "note" ? this.noteInput : this.input;
    fieldInput.setValue(
      field === "note" ? this.state.notes[index]! : this.state.drafts[index]!.text,
    );
    fieldInput.handleInput("\x05"); // continue the saved draft at its end
  }

  /** Leaving the field, or the tab, keeps what was typed as a draft on the row. */
  private keepDraft(): void {
    const index = currentQuestionIndex(this.state);
    if (this.state.editing === undefined || index === undefined) return;
    this.state =
      this.state.editing === "note"
        ? saveNote(this.state, index, this.noteInput.getValue())
        : saveWriteIn(this.state, index, this.input.getValue());
  }

  private applyOutcome(outcome: StateOutcome): void {
    this.state = outcome.state;
    this.syncFocus();
    if (outcome.result) this.finish(outcome.result);
    else this.tui.requestRender();
  }

  private startEdit(field: EditField): void {
    const index = currentQuestionIndex(this.state);
    if (index === undefined || this.state.editing === field) return;
    this.keepDraft();
    this.state = startEditing(this.state, field);
    this.syncEditInput(field, index);
    this.tui.requestRender();
  }

  private stopEdit(): void {
    this.keepDraft();
    this.state = stopEditing(this.state);
    this.syncFocus();
    this.tui.requestRender();
  }

  private switchTab(tab: number): void {
    this.keepDraft();
    this.state = goTab(this.state, tab);
    this.syncFocus();
    this.tui.requestRender();
  }

  private shiftTab(step: number): void {
    if (this.state.tabs.length < 2) return;
    this.keepDraft();
    this.state = cycleTab(this.state, step);
    this.syncFocus();
    this.tui.requestRender();
  }

  private scrollOffset(
    key: "questionOffset" | "reviewOffset" | "previewOffset",
    step: number,
    max: number,
  ): void {
    const next = clampOffset(this.state[key], step, max);
    if (next === this.state[key]) return;
    this.state = { ...this.state, [key]: next };
    this.tui.requestRender();
  }

  private requestCancel(): void {
    if (this.state.editing) this.keepDraft();
    this.state = askCancel(this.state);
    this.syncFocus();
    this.tui.requestRender();
  }

  private finish(result: QuestionsResult): void {
    if (this.closed) return;
    this.closed = true;
    this.focused = false;
    this.done(result);
  }

  private activate(item: Item): void {
    const targetField = item.kind === "custom" ? "answer" : item.kind;
    if (this.state.editing !== undefined && this.state.editing !== targetField) this.keepDraft();
    const prevEditing = this.state.editing;
    const outcome = activateItem(this.state, item);
    this.state = outcome.state;
    if (outcome.result) {
      this.syncFocus();
      this.finish(outcome.result);
      return;
    }
    if (this.state.editing && this.state.editing !== prevEditing) {
      const index = currentQuestionIndex(this.state);
      if (index !== undefined) this.syncEditInput(this.state.editing, index);
    } else {
      this.syncFocus();
    }
    this.tui.requestRender();
  }

  private runFooterIntent(intent: FooterIntent): void {
    switch (intent) {
      case "save":
        this.applyOutcome(commitText(this.state, this.editingInput.getValue()));
        return;
      case "back":
        this.stopEdit();
        return;
      case "submit":
        this.applyOutcome(trySubmit(this.state));
        return;
      case "continue":
        this.applyOutcome(submitMultiSelect(this.state));
        return;
      case "activate": {
        const item = itemsOf(currentQuestion(this.state))[this.state.row];
        if (item) this.activate(item);
        return;
      }
      case "note":
        this.startEdit("note");
        return;
    }
  }

  handleInput(data: string): void {
    const cleared = clearHover(this.state);
    if (cleared.changed) {
      this.state = cleared.state;
      this.tui.requestRender();
    }
    const question = currentQuestion(this.state);
    const intent = resolveKey(parseKey(data), {
      editing: this.state.editing,
      confirming: this.state.confirming,
      isReview: currentTab(this.state).kind === "review",
      isMultiSelect: question?.multiSelect === true,
      hasPreviewScroll: this.previewMax > 0,
      questionCount: this.state.questions.length,
      choiceCount: question ? question.options.length + 1 : 0,
    });
    if (!intent) return;
    switch (intent.kind) {
      case "cancel":
        this.finish({ answers: [], cancelled: true });
        return;
      case "askCancel":
        this.requestCancel();
        return;
      case "clearConfirming":
        this.state = clearConfirming(this.state);
        this.tui.requestRender();
        return;
      case "stopEditing":
        this.stopEdit();
        return;
      case "commitText":
        this.applyOutcome(commitText(this.state, this.editingInput.getValue()));
        return;
      case "editInput":
        this.editingInput.handleInput(data);
        this.tui.requestRender();
        return;
      case "move": {
        const next = moveRow(this.state, intent.delta, this.reviewMaxOffset);
        if (next !== this.state) {
          this.state = next;
          this.tui.requestRender();
        }
        return;
      }
      case "cycleTab":
        this.shiftTab(intent.delta);
        return;
      case "goTab":
        this.switchTab(intent.tab);
        return;
      case "scrollReview":
        this.scrollOffset("reviewOffset", intent.delta, this.reviewMaxOffset);
        return;
      case "scrollPreview":
        this.scrollOffset("previewOffset", intent.delta, this.previewMax);
        return;
      case "scrollQuestion":
        this.scrollOffset("questionOffset", intent.delta, this.questionMaxOffset);
        return;
      case "startEditing":
        this.startEdit(intent.field);
        return;
      case "submitMultiSelect":
        this.applyOutcome(submitMultiSelect(this.state));
        return;
      case "submit":
        this.applyOutcome(trySubmit(this.state));
        return;
      case "activateRow": {
        const item = itemsOf(question)[this.state.row];
        if (item) this.activate(item);
        return;
      }
      case "toggleRow": {
        const item = itemsOf(question)[this.state.row];
        if (item?.kind === "option" && question?.multiSelect) {
          this.applyOutcome(chooseOption(this.state, item.index));
        }
        return;
      }
      case "pickSlot": {
        const item = itemsOf(question)[intent.slot];
        if (item && (item.kind === "option" || item.kind === "custom")) {
          this.state = { ...this.state, row: intent.slot };
          this.activate(item);
        }
        return;
      }
    }
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const { x, row } = bodyCoords(event.x, event.y);
    const onCaption = event.y === 0 ? cellAt(this.captionCells, event.x)?.hit : undefined;
    const tab = !this.state.confirming ? captionHitStep(onCaption) : undefined;
    const pressed = this.footer?.row === row ? cellAt(this.footer.cells, x) : undefined;
    const buttonIndex = pressed ? footerHitIndex(pressed.hit) : undefined;
    const buttonIntent = buttonIndex !== undefined ? this.footer?.intents[buttonIndex] : undefined;
    const close = closeOf(onCaption);
    const items = itemsOf(currentQuestion(this.state));

    if (event.type === "move") {
      const item = !this.state.confirming && x >= 0 ? hitAt(this.hits, x, row) : undefined;
      const hoverReview = item?.kind === "review" ? item.question : undefined;
      const over =
        item && !this.state.editing ? items.findIndex((other) => sameItem(other, item)) : -1;
      const hoverRow = over < 0 ? undefined : over;
      const hoverButton = pressed?.start;
      if (
        this.state.hoverTab !== tab ||
        this.state.hoverButton !== hoverButton ||
        this.state.hoverReview !== hoverReview ||
        this.state.hoverRow !== hoverRow ||
        this.state.hoverClose !== close
      ) {
        this.state = {
          ...this.state,
          hoverClose: close,
          hoverTab: tab,
          hoverButton,
          hoverReview,
          hoverRow,
        };
        this.tui.requestRender();
      }
    }

    if (event.button === "left" && (tab !== undefined || pressed || close)) {
      if (event.type === "press") return { handled: true, focus: true };
      if (event.type === "click") {
        if (close === "close") this.requestCancel();
        else if (close === "discard") this.finish({ answers: [], cancelled: true });
        else if (close === "keep") {
          this.state = clearConfirming(this.state);
          this.tui.requestRender();
        } else if (tab !== undefined) this.switchTab(tab);
        else if (buttonIntent) this.runFooterIntent(buttonIntent);
        return { handled: true };
      }
    }

    if (x < 0 || row < 0 || this.state.confirming) return undefined;

    if (event.type === "wheel" && event.wheelDelta) {
      const step = event.wheelDelta < 0 ? -1 : 1;
      const region = wheelTarget(
        x,
        row,
        this.previewCells,
        this.previewMax,
        this.questionRows,
        this.questionMaxOffset,
      );
      if (region === "preview") this.scrollOffset("previewOffset", step, this.previewMax);
      else if (region === "question")
        this.scrollOffset("questionOffset", step, this.questionMaxOffset);
      else {
        const next = moveRow(this.state, step, this.reviewMaxOffset);
        if (next !== this.state) {
          this.state = next;
          this.tui.requestRender();
        }
      }
      return { handled: true };
    }

    const item = hitAt(this.hits, x, row);
    if (!item) return undefined;
    if (event.type === "move") return { handled: true };
    if (event.button !== "left" || (event.type !== "press" && event.type !== "click")) {
      return undefined;
    }

    const index = items.findIndex((candidate) => sameItem(candidate, item));
    if (item.kind === "custom" || item.kind === "note") {
      const field: EditField = item.kind === "note" ? "note" : "answer";
      if (event.type === "press") {
        // Keep `row` synchronized with the open editor if another field is active.
        if (index >= 0 && !this.state.editing) {
          this.state = { ...this.state, row: index };
          this.tui.requestRender();
        }
        return { handled: true, focus: true };
      }
      if (this.state.editing !== field) {
        this.startEdit(field);
        return { handled: true };
      }
      return (
        this.editingInput.handleMouse?.({ ...event, x: editInputX(field, index, x), y: 0 }) ?? {
          handled: true,
        }
      );
    }

    if (event.type === "press") {
      if (index >= 0 && !this.state.editing) {
        this.state = { ...this.state, row: index, warning: undefined };
        this.tui.requestRender();
      }
      return { handled: true, focus: true };
    }
    if (index >= 0) this.state = { ...this.state, row: index };
    this.activate(item);
    return { handled: true };
  }

  render(width: number): string[] {
    const rendered = renderDialog(this.state, {
      theme: this.theme,
      width,
      terminalRows: this.tui.terminal.rows,
      input: this.input,
      noteInput: this.noteInput,
    });
    this.state = rendered.state;
    this.hits = rendered.hits;
    this.captionCells = rendered.captionCells;
    this.footer = rendered.footer;
    this.questionMaxOffset = rendered.questionMaxOffset;
    this.questionRows = rendered.questionRows;
    this.previewMax = rendered.previewMax;
    this.previewCells = rendered.previewCells;
    this.reviewMaxOffset = rendered.reviewMaxOffset;
    return rendered.lines;
  }
}
