/**
 * What a key does in a terminal site whose focus the kit draws (`keyRing` in `claude.tsx`): a
 * step of the kit's own focus, Enter on what it rests on, or nothing, and which keys it can bind.
 * The words are the engine's `ui.key` spelling. No host imports, so a spec reads it as it is.
 */

/** A key as the engine's `ui.key` hands it. */
export type KeyPress = { key: string; shift?: true; ctrl?: true; meta?: true };

/** What a key means to a site that keeps its own focus. */
export type RingStep = { by: -1 | 1 } | { enter: true };

const LETTER = /^[a-z]$/;
const DIGIT = /^[0-9]$/;
// ASCII punctuation, as a Button's `hotkey` takes it: the marks between the letters and digits.
const MARK = /^[!-/:-@[-`{-~]$/;

/** Whether `key` can be bound in a site: one lowercase letter, a digit or an ASCII mark. */
export const isBindable = (key: string) => LETTER.test(key) || DIGIT.test(key) || MARK.test(key);

/**
 * The step `e` is in a site that keeps its own focus, or none, for a key the site leaves to the
 * engine. Tab and the arrows step: Left and Right as Up and Down, since passed on in a pane Left
 * opens the agents view. Escape, Space, a modified key and the bound keys go on: Escape closes a
 * pane or leaves the band, and the engine presses a bound key's Button.
 */
export function ringStep(e: KeyPress): RingStep | undefined {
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
    default:
      return undefined;
  }
}
