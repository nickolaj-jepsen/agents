/** Pure key-intent resolver for the questions dialog. */
import { digitChoice } from "@agents/kit-card/contract.ts";
import type { EditField } from "./types.ts";

export type NamedKey =
  | "ctrl+c"
  | "escape"
  | "enter"
  | "up"
  | "down"
  | "left"
  | "right"
  | "tab"
  | "shift+tab"
  | "shift+up"
  | "shift+down"
  | "shift+left"
  | "shift+right";

export type KeyEvent = { kind: "named"; key: NamedKey } | { kind: "raw"; data: string };

export interface KeyContext {
  readonly editing: EditField | undefined;
  readonly confirming: boolean;
  readonly isReview: boolean;
  readonly isMultiSelect: boolean;
  readonly hasPreviewScroll: boolean;
  readonly questionCount: number;
  /** Number of directly pickable rows on the current question (options + write-in). */
  readonly choiceCount: number;
}

export type KeyIntent =
  | { kind: "cancel" }
  | { kind: "askCancel" }
  | { kind: "clearConfirming" }
  | { kind: "stopEditing" }
  | { kind: "commitText" }
  | { kind: "editInput" }
  | { kind: "move"; delta: -1 | 1 }
  | { kind: "cycleTab"; delta: -1 | 1 }
  | { kind: "scrollReview"; delta: -3 | 3 }
  | { kind: "scrollPreview"; delta: -3 | 3 }
  | { kind: "scrollQuestion"; delta: -3 | 3 }
  | { kind: "startEditing"; field: EditField }
  | { kind: "submitMultiSelect" }
  | { kind: "submit" }
  | { kind: "goTab"; tab: number }
  | { kind: "activateRow" }
  | { kind: "toggleRow" }
  | { kind: "pickSlot"; slot: number };

/**
 * Resolve a normalized key event against the dialog's current mode.
 *
 * `Ctrl+C` is always an immediate cancel — even while editing a field or
 * confirming discard — because it means "stop", not "ask".
 */
export function resolveKey(event: KeyEvent, ctx: KeyContext): KeyIntent | undefined {
  if (event.kind === "named" && event.key === "ctrl+c") return { kind: "cancel" };

  if (ctx.editing) {
    if (event.kind === "named") {
      if (event.key === "escape") return { kind: "stopEditing" };
      if (event.key === "enter") return { kind: "commitText" };
      if (event.key === "tab") return { kind: "cycleTab", delta: 1 };
      if (event.key === "shift+tab") return { kind: "cycleTab", delta: -1 };
    }
    return { kind: "editInput" };
  }

  if (ctx.confirming) {
    // Enter confirms the discard; any other key keeps the draft.
    return event.kind === "named" && event.key === "enter"
      ? { kind: "cancel" }
      : { kind: "clearConfirming" };
  }

  if (event.kind === "named") {
    switch (event.key) {
      case "escape":
        return { kind: "askCancel" };
      case "up":
        return { kind: "move", delta: -1 };
      case "down":
        return { kind: "move", delta: 1 };
      case "tab":
      case "right":
        return { kind: "cycleTab", delta: 1 };
      case "shift+tab":
      case "left":
        return { kind: "cycleTab", delta: -1 };
      case "shift+up":
      case "shift+down": {
        const delta = event.key === "shift+down" ? 3 : -3;
        if (ctx.isReview) return { kind: "scrollReview", delta };
        if (ctx.hasPreviewScroll) return { kind: "scrollPreview", delta };
        return { kind: "scrollQuestion", delta };
      }
      case "shift+left":
      case "shift+right":
        return { kind: "scrollQuestion", delta: event.key === "shift+right" ? 3 : -3 };
      case "enter":
        return ctx.isReview ? { kind: "submit" } : { kind: "activateRow" };
    }
    return undefined;
  }

  const { data } = event;
  if (data === "k") return { kind: "move", delta: -1 };
  if (data === "j") return { kind: "move", delta: 1 };
  if (data === "n" && !ctx.isReview) return { kind: "startEditing", field: "note" };
  if (data === "s" && ctx.isMultiSelect) return { kind: "submitMultiSelect" };

  if (ctx.isReview) {
    const index = digitChoice(data);
    return index >= 0 && index < ctx.questionCount ? { kind: "goTab", tab: index } : undefined;
  }

  if (data === " ") return { kind: "toggleRow" };

  const slot = /^[a-e]$/i.test(data) ? data.toUpperCase().charCodeAt(0) - 65 : digitChoice(data);
  if (slot >= 0 && slot < ctx.choiceCount) return { kind: "pickSlot", slot };
  return undefined;
}
