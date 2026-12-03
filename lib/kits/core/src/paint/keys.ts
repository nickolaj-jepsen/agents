/**
 * What a key does in a terminal site whose focus the kit draws (`ring` in `claude.tsx`): a step
 * of the kit's own focus, Enter on what it rests on, one of the keys the site binds, or nothing.
 * The words are the engine's `ui.key` spelling. No host imports, so a spec reads it as it is.
 */

/** A key as the engine's `ui.key` hands it. */
export type KeyPress = { key: string; shift?: true; ctrl?: true; meta?: true };

/** What a key means to a site that keeps its own focus. */
export type RingStep = { by: -1 | 1 } | { enter: true } | { key: string };

const LETTER = /^[a-z]$/i;
const DIGIT = /^[0-9]$/;
// ASCII punctuation, as a Button's `hotkey` takes it: the marks between the letters and digits.
const MARK = /^[!-/:-@[-`{-~]$/;

/** Whether `key` can be bound in a site: one lowercase letter, a digit or an ASCII mark. */
export const isBindable = (key: string) =>
  (LETTER.test(key) && key === key.toLowerCase()) || DIGIT.test(key) || MARK.test(key);

/**
 * The step `e` is in a site that binds `keys`, or none, for a key the site leaves to the engine.
 * Tab and the arrows step: Left and Right as Up and Down, since passed on in a pane Left opens
 * the agents view. Escape, Space and the rest go on: Escape closes a pane or leaves the band.
 * A letter is matched without its Shift, as the engine's hotkeys are; a mark as it is typed.
 */
export function ringStep(e: KeyPress, keys: readonly string[] = []): RingStep | undefined {
  if (e.ctrl || e.meta) return undefined;
  switch (e.key) {
    case "tab":
      return { by: e.shift ? -1 : 1 };
    case "up":
    case "left":
      return e.shift ? undefined : { by: -1 };
    case "down":
    case "right":
      return e.shift ? undefined : { by: 1 };
    case "return":
      return e.shift ? undefined : { enter: true };
  }
  if ([...e.key].length !== 1) return undefined;
  const key = LETTER.test(e.key) ? e.key.toLowerCase() : e.key;
  return keys.includes(key) ? { key } : undefined;
}
