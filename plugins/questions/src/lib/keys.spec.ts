import { describe, expect, it } from "vitest";
import { resolveKey, type KeyContext } from "./keys.ts";

const ctx = (overrides: Partial<KeyContext> = {}): KeyContext => ({
  editing: undefined,
  confirming: false,
  isReview: false,
  isMultiSelect: false,
  hasPreviewScroll: false,
  questionCount: 2,
  choiceCount: 3, // 2 options + 1 write-in
  ...overrides,
});

describe("resolveKey", () => {
  it("always cancels immediately on ctrl+c in every mode", () => {
    const ctrlC = { kind: "named", key: "ctrl+c" } as const;
    expect(resolveKey(ctrlC, ctx())).toEqual({ kind: "cancel" });
    expect(resolveKey(ctrlC, ctx({ editing: "answer" }))).toEqual({ kind: "cancel" });
    expect(resolveKey(ctrlC, ctx({ editing: "note" }))).toEqual({ kind: "cancel" });
    expect(resolveKey(ctrlC, ctx({ confirming: true }))).toEqual({ kind: "cancel" });
    expect(resolveKey(ctrlC, ctx({ isReview: true }))).toEqual({ kind: "cancel" });
  });

  it("handles editing keys and forwards text and arrows to the input without confusing literal words", () => {
    const editing = ctx({ editing: "answer" });
    expect(resolveKey({ kind: "named", key: "escape" }, editing)).toEqual({ kind: "stopEditing" });
    expect(resolveKey({ kind: "named", key: "enter" }, editing)).toEqual({ kind: "commitText" });
    expect(resolveKey({ kind: "named", key: "tab" }, editing)).toEqual({
      kind: "cycleTab",
      delta: 1,
    });
    expect(resolveKey({ kind: "named", key: "shift+tab" }, editing)).toEqual({
      kind: "cycleTab",
      delta: -1,
    });
    expect(resolveKey({ kind: "named", key: "left" }, editing)).toEqual({ kind: "editInput" });
    expect(resolveKey({ kind: "raw", data: "tab" }, editing)).toEqual({ kind: "editInput" });
    expect(resolveKey({ kind: "raw", data: "enter" }, editing)).toEqual({ kind: "editInput" });
    expect(resolveKey({ kind: "raw", data: "hello" }, editing)).toEqual({ kind: "editInput" });
  });

  it("confirms discard only on enter and keeps draft on any other key", () => {
    const confirming = ctx({ confirming: true });
    expect(resolveKey({ kind: "named", key: "enter" }, confirming)).toEqual({ kind: "cancel" });
    expect(resolveKey({ kind: "named", key: "escape" }, confirming)).toEqual({
      kind: "clearConfirming",
    });
    expect(resolveKey({ kind: "raw", data: "a" }, confirming)).toEqual({
      kind: "clearConfirming",
    });
  });

  it("routes navigation, scroll, note, multi-select submit, and slot shortcuts", () => {
    expect(resolveKey({ kind: "named", key: "escape" }, ctx())).toEqual({ kind: "askCancel" });
    expect(resolveKey({ kind: "named", key: "up" }, ctx())).toEqual({ kind: "move", delta: -1 });
    expect(resolveKey({ kind: "raw", data: "k" }, ctx())).toEqual({ kind: "move", delta: -1 });
    expect(resolveKey({ kind: "named", key: "down" }, ctx())).toEqual({ kind: "move", delta: 1 });
    expect(resolveKey({ kind: "raw", data: "j" }, ctx())).toEqual({ kind: "move", delta: 1 });
    expect(resolveKey({ kind: "named", key: "tab" }, ctx())).toEqual({
      kind: "cycleTab",
      delta: 1,
    });
    expect(resolveKey({ kind: "named", key: "right" }, ctx())).toEqual({
      kind: "cycleTab",
      delta: 1,
    });
    expect(resolveKey({ kind: "named", key: "shift+tab" }, ctx())).toEqual({
      kind: "cycleTab",
      delta: -1,
    });
    expect(resolveKey({ kind: "named", key: "left" }, ctx())).toEqual({
      kind: "cycleTab",
      delta: -1,
    });

    // Shift+Up/Down switches target by mode.
    expect(resolveKey({ kind: "named", key: "shift+down" }, ctx({ isReview: true }))).toEqual({
      kind: "scrollReview",
      delta: 3,
    });
    expect(resolveKey({ kind: "named", key: "shift+up" }, ctx({ hasPreviewScroll: true }))).toEqual(
      {
        kind: "scrollPreview",
        delta: -3,
      },
    );
    expect(resolveKey({ kind: "named", key: "shift+down" }, ctx())).toEqual({
      kind: "scrollQuestion",
      delta: 3,
    });
    expect(resolveKey({ kind: "named", key: "shift+left" }, ctx())).toEqual({
      kind: "scrollQuestion",
      delta: -3,
    });

    // Question actions.
    expect(resolveKey({ kind: "raw", data: "n" }, ctx())).toEqual({
      kind: "startEditing",
      field: "note",
    });
    expect(resolveKey({ kind: "raw", data: "n" }, ctx({ isReview: true }))).toBeUndefined();
    expect(resolveKey({ kind: "raw", data: "s" }, ctx({ isMultiSelect: true }))).toEqual({
      kind: "submitMultiSelect",
    });
    expect(resolveKey({ kind: "raw", data: "s" }, ctx({ isMultiSelect: false }))).toBeUndefined();
    expect(resolveKey({ kind: "named", key: "enter" }, ctx())).toEqual({ kind: "activateRow" });
    expect(resolveKey({ kind: "raw", data: " " }, ctx())).toEqual({ kind: "toggleRow" });

    // Letter & digit slots bounded by choiceCount (options + write-in).
    expect(resolveKey({ kind: "raw", data: "a" }, ctx())).toEqual({ kind: "pickSlot", slot: 0 });
    expect(resolveKey({ kind: "raw", data: "C" }, ctx())).toEqual({ kind: "pickSlot", slot: 2 });
    expect(resolveKey({ kind: "raw", data: "3" }, ctx())).toEqual({ kind: "pickSlot", slot: 2 });
    expect(resolveKey({ kind: "raw", data: "d" }, ctx())).toBeUndefined();
    expect(resolveKey({ kind: "raw", data: "4" }, ctx())).toBeUndefined();
  });

  it("handles review tab submit and numbered jumps", () => {
    const review = ctx({ isReview: true, questionCount: 3 });
    expect(resolveKey({ kind: "named", key: "enter" }, review)).toEqual({ kind: "submit" });
    expect(resolveKey({ kind: "raw", data: "1" }, review)).toEqual({ kind: "goTab", tab: 0 });
    expect(resolveKey({ kind: "raw", data: "3" }, review)).toEqual({ kind: "goTab", tab: 2 });
    expect(resolveKey({ kind: "raw", data: "4" }, review)).toBeUndefined();
    expect(resolveKey({ kind: "raw", data: "a" }, review)).toBeUndefined();
  });
});
