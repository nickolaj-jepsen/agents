/**
 * The agent's pending question, published as the `ASK` label on its own terminal, where Herdr's
 * sidebar reads it and offers to answer. The value is `@agents/herdr/ask.ts`'s to write and to read;
 * this keeps track of which call is in front.
 */
import { askValue } from "@agents/herdr/ask.ts";
import { ASK, LEGACY_ASK } from "@agents/herdr/labels.ts";
import type { Labeler } from "./labeler.ts";

/** Publishes the pending question of `tool` as a label. Best effort: a failed `hc` is not the agent's problem. */
export function createAskLabel(options: { labeler: Labeler; tool: string }) {
  // Insertion order is dialog order: pi stacks each question's dialog on the last
  // (pushExtensionDialog in interactive-mode.js), so the most recently started pending call is the
  // one whose dialog takes the key. Claude Code asks one at a time, so this holds there too.
  const pending = new Map<string, string>();
  const label = (value: string) => options.labeler.set({ [ASK]: value });
  const front = () => [...pending.values()].at(-1) ?? "";
  return {
    start(id: string, name: string, args: unknown) {
      if (name !== options.tool) return;
      const value = askValue(id, args);
      if (!value) return;
      pending.delete(id);
      pending.set(id, value);
      return label(value);
    },
    end(id: string, name: string) {
      if (name !== options.tool || !pending.has(id)) return;
      const wasFront = [...pending.keys()].at(-1) === id;
      pending.delete(id);
      // An end below the front dialog leaves the label as it is.
      return wasFront ? label(front()) : undefined;
    },
    /** Remove whatever is there, even a label an earlier agent left, under either key. */
    clear() {
      pending.clear();
      return options.labeler.set({ [ASK]: "", [LEGACY_ASK]: "" });
    },
  };
}
