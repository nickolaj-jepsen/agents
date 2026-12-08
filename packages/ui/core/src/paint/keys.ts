/**
 * What a key does in a terminal site whose focus the kit draws (`ring` in `claude.tsx`): a
 * step of the kit's own focus, Enter on what it rests on, a key the site binds, or nothing.
 * The words are the engine's `ui.key` spelling. No host imports, so a spec reads it as it is.
 */

/** A key as the engine's `ui.key` hands it, and the site it was pressed in. */
export type KeyPress = {
  key: string;
  shift?: true;
  ctrl?: true;
  meta?: true;
  component?: string;
};

/** What a key means to a site that keeps its own focus. */
export type RingStep = { by: -1 | 1 } | { enter: true };

/** A key a site binds, and what it does there. */
export type RingKey = { key: string; press: () => unknown };

const LETTER = /^[a-z]$/;
const DIGIT = /^[0-9]$/;
// ASCII punctuation, as a Button's `hotkey` takes it: the marks between the letters and digits.
const MARK = /^[!-/:-@[-`{-~]$/;

/** Whether `key` can be bound in a site: one lowercase letter, a digit or an ASCII mark. */
export const isBindable = (key: string) => LETTER.test(key) || DIGIT.test(key) || MARK.test(key);

/**
 * The step `e` is in a site that keeps its own focus, or none. Tab and the arrows step: Left
 * and Right as Up and Down, since passed on in a pane Left opens the agents view. Escape, Space,
 * a modified key and the rest are no step: Escape closes a pane or leaves the band.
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

/** What a site's ring was drawn with: Enter's action and the keys it binds. */
type Site = { enter: () => unknown; keys: readonly RingKey[] };

/** Each site's ring by the elements it was drawn with last. */
const sites = new WeakMap<object, Site>();

/** The work of the keys taken so far, one after the other, in the order they came. */
let taken: Promise<unknown> = Promise.resolve();

const queue = (work: () => unknown) => {
  taken = taken.then(work).catch(() => undefined);
};

/** Settles once the work of every key taken so far has run. */
export const ringSettled = (): Promise<unknown> => taken;

/**
 * Runs `work` behind the keys taken so far and settles once it has: what the rest of a band
 * row's seat does with the ring's `enter`, so an Enter read with a Tab acts where that step ends.
 */
export const afterKeys = (work: () => unknown): Promise<unknown> => {
  queue(work);
  return taken;
};

/**
 * Records what a site's ring does, for `ringKey`: `ring` calls it as it draws. Answers the keys
 * a Button can carry (`isBindable`), the only ones `ringKey` presses.
 * @param k The elements the ring is drawn with.
 */
export function bindRing(
  k: object,
  enter: () => unknown,
  keys: readonly RingKey[] = [],
): RingKey[] {
  const bound = keys.filter(({ key }) => isBindable(key));
  sites.set(k, { enter, keys: bound });
  return bound;
}

/** The key the site binds that `e` presses: a mark may come with Shift (`?`), a letter not. */
const boundOf = (e: KeyPress, keys: readonly RingKey[]) =>
  e.shift && !MARK.test(e.key) ? undefined : keys.find(({ key }) => key === e.key);

/**
 * For a mod's `ui.key` hook on a site it drew `ring` in: whether the key is the site's. When
 * it is, its work (`move`, the ring's `enter`, or a bound key's `press`) is queued behind the
 * keys before it and this answers at once, so the hook takes the key (`{}`) within the
 * engine's 50 ms. Otherwise the hook passes it on (`next(e)`): a key at the prompt, Escape,
 * Space, a modified key, the rest.
 * @param k The elements the site's ring was drawn with last; none answers no.
 * @param move A step of the kit's focus: -1 back, 1 on.
 */
export function ringKey(
  e: KeyPress,
  k: object | undefined,
  move: (by: -1 | 1) => unknown,
): boolean {
  const site = k && e.component !== "Prompt" ? sites.get(k) : undefined;
  if (!site || e.ctrl || e.meta) return false;
  const step = ringStep(e);
  const work = step
    ? "by" in step
      ? () => move(step.by)
      : site.enter
    : boundOf(e, site.keys)?.press;
  if (!work) return false;
  queue(work);
  return true;
}

/** The address of a button that carries one key and draws nothing. */
export const keyAddress = (key: string) => `kit-key-${key}`;

/**
 * The buttons that draw nothing which a pane seated `full` keeps its ring on, where no `ui.key`
 * is raised and the engine moves its own ring: it rests on `rest` (`autoFocus`, Enter presses
 * it), and a step lands on `up` or `down` beside it, which `ringLanding` reads as a step of the
 * kit's focus while the ring stays at rest. A band row keeps `rest` and `down`, for the keys
 * read at once that raise no `ui.key` there either: on nothing, an Enter among them presses
 * nothing.
 */
export const SEAT = { up: "kit-seat-up", rest: "kit-seat-rest", down: "kit-seat-down" } as const;

/** Whether the ring is landing on the full seat's rest, which a mod's `ui.focus` hook lets it do. */
export const isSeatRest = (element: string | undefined) => element === SEAT.rest;

/**
 * For a band row's `ui.focus` hook, when a landing on one of the row's own elements gives it the
 * keys: the same landing on the rest of its seat, to pass on (`next(seated(e))`). The band is
 * every mod's, and a key there is named for the mod whose element holds the ring: at rest on the
 * row that holds the keys, it names that row, and Enter presses what the row's focus is on. A
 * resting ring stayed put when another mod's row before it drew more buttons (seen on Claude
 * Code 2.1.337), and no mod can put it back on nothing.
 */
export const seated = <E extends { element?: string }>(e: E): E => ({ ...e, element: SEAT.rest });

/**
 * For a mod's `ui.focus` hook on a site whose ring rests on nothing, which keeps the ring off the
 * site's rows (`{}`): whether the ring's landing on `element` was a step, and if so queues
 * `move` behind the keys `ringKey` took. `ui.key` is not raised for keys read at once (a burst of
 * arrows, one held down), so the engine moves the ring for those itself: from nothing, Down and
 * Tab land on the site's first Button, which is the ring's first key when `ring` is drawn
 * first in the site, and Shift+Tab on the engine's own stop, which names no element. Up lands on
 * the site's last Button, which is not told apart from a click on it. Seen on Claude Code 2.1.334.
 * In a pane seated `full` the ring rests on `SEAT.rest`, and a landing on `SEAT.up` or
 * `SEAT.down` is a step whether or not the site was held. A band row asks only while it holds
 * the keys: any other landing on one of its own gives it them (`seated`).
 * @param isHeld Whether the site held the keys before: a landing that gives it them is a take.
 * @param move A step of the kit's focus: -1 back, 1 on.
 */
export function ringLanding(
  element: string | undefined,
  isHeld: boolean,
  move: (by: -1 | 1) => unknown,
): boolean {
  const by =
    element === SEAT.up
      ? -1
      : element === SEAT.down
        ? 1
        : !isHeld
          ? undefined
          : element === undefined
            ? -1
            : element.startsWith(keyAddress(""))
              ? 1
              : undefined;
  if (!by) return false;
  queue(() => move(by));
  return true;
}
