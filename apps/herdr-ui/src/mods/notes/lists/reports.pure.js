// What the Reports list holds and how its keys walk it, without drawing: a spec imports it as is.

/** The notes the Reports list holds: the store's `reports/` folder, newest first, each a report. */
export const reportsOf = (snapshot) =>
  (snapshot?.groups ?? [])
    .filter((group) => group.label === "reports" && !group.isMemory)
    .flatMap((group) => group.notes)
    .filter((note) => note.kind === "markdown")
    .map((note) => (note.type ? note : { ...note, type: "report" }))
    .sort((a, b) => b.at - a.at);

/**
 * A key in the list: the row the cursor moves to, and the note Enter opens.
 * @returns {{ cursor?: string, open?: object } | null} null when the key is not the list's.
 */
export function stepReports(notes, cursor, key) {
  const at = notes.findIndex((note) => note.id === cursor);
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    if (!notes.length) return {};
    const next = notes[Math.min(notes.length - 1, Math.max(0, at < 0 ? 0 : at + step))];
    return { cursor: next.id };
  }
  if (key === "enter" && at >= 0) return { open: notes[at] };
  return null;
}
