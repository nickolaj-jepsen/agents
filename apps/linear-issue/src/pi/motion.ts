/** The timer that moves the draft's pending mark in pi: it runs while the draft is being written. */
import { SPINNER_MS } from "@agents/kit-core/paint/pi.ts";

export type Motion = {
  /** Starts the timer while `isMoving` and none runs; clears it once it is not. */
  sync: (isMoving: boolean) => void;
  /** Whether a timer is running. */
  readonly isRunning: boolean;
};

/** A timer that calls `redraw` every `SPINNER_MS` while `sync(true)` was the last word. */
export function motion(redraw: () => void): Motion {
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    sync(isMoving) {
      if (isMoving && !timer) {
        timer = setInterval(redraw, SPINNER_MS);
        timer.unref?.();
      } else if (!isMoving && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    },
    get isRunning() {
      return timer !== undefined;
    },
  };
}
