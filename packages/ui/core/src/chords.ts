/**
 * The two-key chords of Claude Code's terminal, one per mod, as `ui.key` spells them: the
 * whole chord in one `key` (`ctrl+x n`). The engine raises one only when nothing of the
 * person's binds it. No host imports, so a spec reads the table as it is.
 */

/** The key every chord starts with. */
export const CHORD_PREFIX = "ctrl+x";

/**
 * Each mod's chord: the letter after the prefix. A letter belongs to one mod. Claude Code
 * 2.1.337 keeps `ctrl+x a` and `ctrl+x r` for itself, and 2.1.352 `ctrl+x o` and `ctrl+x y`
 * too (allow once, always allow): none of them ever reaches a `ui.key` hook. The other letters
 * probed (`d`, `f`, `g`, `i`, `l`, `n`, `q`, `w`) arrive.
 */
export const CHORDS = {
  answer: "q",
  docfix: "d",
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
