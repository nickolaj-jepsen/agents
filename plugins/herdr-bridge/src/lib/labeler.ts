/**
 * The bridge's one way to tell Herdr anything: labels on the agent's own terminal, set with
 * `hc label <terminal> <key>=<value>...`. Both halves use it. Writes go out one at a time and in
 * order, and a value that did not change is not written again. When `hc` fails the agent carries on,
 * and the next `set`, of any key, writes what failed as well.
 */
import { labelArg } from "@agents/herdr/labels.ts";

export type Run = (args: string[]) => Promise<unknown>;

export type Labeler = {
  /**
   * Sets each key to its value (`""` clears it), with any write that failed before; resolves once
   * `hc` has answered.
   */
  set(values: Record<string, string>): Promise<void>;
  /** Whether the last write failed, and why. */
  lastError(): string | undefined;
};

export function createLabeler(options: {
  terminal: string;
  run: Run;
  onError?: (error: unknown) => void;
}): Labeler {
  const written = new Map<string, string>();
  const failed = new Map<string, string>();
  let queue: Promise<void> = Promise.resolve();
  let lastError: string | undefined;
  return {
    set(values) {
      const wanted = { ...Object.fromEntries(failed), ...values };
      failed.clear();
      const changed = Object.entries(wanted).filter(([key, value]) => written.get(key) !== value);
      if (!changed.length) return queue;
      for (const [key, value] of changed) written.set(key, value);
      const args = ["label", options.terminal, ...changed.map(([k, v]) => labelArg(k, v))];
      queue = queue.then(
        () =>
          options.run(args).then(
            () => {
              lastError = undefined;
            },
            (error: unknown) => {
              for (const [key, value] of changed) {
                // A newer value of the key is already on its way.
                if (written.get(key) !== value) continue;
                written.delete(key);
                failed.set(key, value);
              }
              lastError = error instanceof Error ? error.message : String(error);
              options.onError?.(error);
            },
          ),
        () => undefined,
      );
      return queue;
    },
    lastError: () => lastError,
  };
}
