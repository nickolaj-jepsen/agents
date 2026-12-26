// A draw Herdr stops (about 50 ms of clock time) throws where nothing can catch it, and
// `status().errors` stays empty: the last picture stays under a strip. The only trace is that a
// draw began and never ended, so a flag set at its start and cleared at its end tells a later tick.
// The rows of a virtual list are built after `render` returned, in a call of their own: one stopped
// there leaves the list blank with no strip at all, so a copy keeps a second watch for its rows.
// Pure: no Herdr, so a spec drives it.

/** The first wait before a draw that didn't end is asked for again, and the longest. */
export const FIRST = 1000;
export const LONGEST = 30_000;

/** The wait after the n-th failure in a row: 1 s, 2, 4, up to 30 s. */
export const waitAfter = (failures: number): number =>
  Math.min(LONGEST, FIRST * 2 ** Math.max(0, failures - 1));

export interface Heal {
  begin(now: number): void;
  end(): void;
  drop(): void;
  mend(now: number, key?: string): boolean;
}

/**
 * One copy's draw watch. `begin()` first thing in `render`, `end()` when it returned; `mend(now,
 * key)` from a tick says whether to ask for a new draw. `key` names what is drawn: a change of it
 * starts the waits over, as does a draw that ended. `drop()` forgets a draw that is no longer wanted
 * and keeps the waits: rows of a list that the new draw may not have.
 */
export function createHeal(): Heal {
  let open = false;
  let began = 0;
  let draws = 0;
  let counted = 0;
  let failures = 0;
  let due = 0;
  let last: string | undefined;
  return {
    begin(now) {
      open = true;
      began = now;
      draws++;
    },
    end() {
      open = false;
      failures = 0;
    },
    drop() {
      open = false;
    },
    mend(now, key = "") {
      if (key !== last) {
        last = key;
        failures = 0;
        // What is drawn changed: a draw of it is coming from whatever changed it. One that
        // didn't end gets its first wait counted from now.
        counted = draws - (open ? 1 : 0);
      }
      if (!open) return false;
      if (draws !== counted) {
        // A draw began since the last tick and never ended: one more failure.
        counted = draws;
        failures++;
        due = began + waitAfter(failures);
      }
      if (now < due) return false;
      // Asked: if the draw doesn't come, or doesn't end, ask again after the same wait.
      due = now + waitAfter(failures);
      return true;
    },
  };
}
