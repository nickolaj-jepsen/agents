/**
 * The hover of a clickable thing: pi never reports the pointer leaving, and a resting pointer
 * sends nothing, so a hover lapses on its own after `HOVER_MS`.
 */

export const HOVER_MS = 1500;

/** What the hover needs of the state that holds it. */
export type Hovering = {
  hover: string | undefined;
  tui: { requestRender(): void } | undefined;
};

type Timers = {
  setTimeout(fn: () => void, ms: number): { unref?(): unknown };
  clearTimeout(timer: unknown): void;
};

/**
 * The `setHover` for `state`: moves the hover, asks the screen to render when it changed, and
 * clears it again after `HOVER_MS`. The timer does not keep the process alive.
 */
export const hoverSetter = (
  state: Hovering,
  // Through `globalThis`: this package has no Node types and the mod's have no timers.
  timers: Timers = globalThis as unknown as Timers,
): ((group: string | undefined) => void) => {
  let timer: { unref?(): unknown } | undefined;
  const setHover = (group: string | undefined): void => {
    if (timer) timers.clearTimeout(timer);
    timer = group ? timers.setTimeout(() => setHover(undefined), HOVER_MS) : undefined;
    timer?.unref?.();
    if (state.hover === group) return;
    state.hover = group;
    state.tui?.requestRender();
  };
  return setHover;
};
