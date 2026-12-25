/**
 * The two-key chords of Claude Code's terminal, one per mod, as `ui.key` spells them: the
 * whole chord in one `key` (`ctrl+x n`). The engine raises one only when nothing of the
 * person's binds it. No host imports, so a spec reads the table as it is.
 */

/** The key every chord starts with. */
export const CHORD_PREFIX = "ctrl+x";

/**
 * Each mod's chord: the letter after the prefix. A letter belongs to one mod. On Claude Code
 * 2.1.358 `a`, `b`, `d`, `h`, `m`, `o`, `p`, `r`, `x` and `y` never reach a `ui.key` hook: `d`, `o`
 * and `y` deny, allow once and always allow what was blocked, and `x` closes a pane. Every other
 * letter arrives.
 */
export const CHORDS = {
  answer: "q",
  docfix: "v",
  linear: "l",
  notes: "n",
  open: "f",
  git: "g",
  images: "i",
} as const;

/** A mod that has a chord. */
export type ChordName = keyof typeof CHORDS;

/**
 * The `key` a `ui.key` hook is handed when the person presses `name`'s chord. Give it to the
 * hook as its matcher (`on("ui.key", { key: chordKey("notes") }, ...)`): a hook with no `key`
 * hears every key typed at the prompt, and each waits for its answer.
 */
export const chordKey = (name: ChordName): string => `${CHORD_PREFIX} ${CHORDS[name]}`;
