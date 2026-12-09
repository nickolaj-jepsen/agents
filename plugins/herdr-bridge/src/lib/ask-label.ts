/**
 * pi's pending question, published as the `ASK` label on pi's own terminal, where Herdr's sidebar
 * reads it and offers to answer. The value is `@agents/herdr/ask.ts`'s to write and to read; this
 * keeps track of which call is in front and runs `hc label`.
 */
import { ASK_TOOL, askValue } from "@agents/herdr/ask.ts";
import { ASK, labelArg } from "@agents/herdr/labels.ts";

type Run = (args: string[]) => Promise<string>;

/** Publishes pi's pending question as a label on its own terminal. Best effort: a failed `hc` is not pi's problem. */
export function createAskLabel(options: { parent: string; run: Run }) {
  // Insertion order is dialog order: pi stacks each question's dialog on the
  // last (pushExtensionDialog in interactive-mode.js), so the most recently
  // started pending call is the one whose dialog takes the key.
  const pending = new Map<string, string>();
  let queue = Promise.resolve();
  const label = (value: string) => {
    queue = queue
      .then(() => options.run(["label", options.parent, labelArg(ASK, value)]))
      .then(
        () => undefined,
        () => undefined,
      );
    return queue;
  };
  const front = () => [...pending.values()].at(-1) ?? "";
  return {
    start(id: string, name: string, args: unknown) {
      if (name !== ASK_TOOL) return;
      const value = askValue(id, args);
      if (!value) return;
      pending.delete(id);
      pending.set(id, value);
      return label(value);
    },
    end(id: string, name: string) {
      if (name !== ASK_TOOL || !pending.has(id)) return;
      const wasFront = [...pending.keys()].at(-1) === id;
      pending.delete(id);
      // An end below the front dialog leaves the label as it is.
      return wasFront ? label(front()) : undefined;
    },
    /** Remove whatever is there, even a label an earlier pi left behind. */
    clear() {
      pending.clear();
      return label("");
    },
  };
}
