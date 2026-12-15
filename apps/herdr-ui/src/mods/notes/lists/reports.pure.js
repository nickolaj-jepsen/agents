// What the Reports list holds and how its keys walk it, without drawing: a spec imports it as is.

/**
 * The notes the Reports list holds: every Markdown note the catalogue calls a report (`reports/`,
 * and a research note on its own under `research_notes/`), newest first.
 */
export const reportsOf = (snapshot) =>
  (snapshot?.groups ?? [])
    .filter((group) => !group.isMemory)
    .flatMap((group) => group.notes)
    .filter((note) => note.type === "report" && note.kind === "markdown")
    .sort((a, b) => b.at - a.at);

/** Characters of a report's summary: about the two lines its row has. */
export const SUMMARY = 110;

/**
 * What a report's row says under its title: its summary (the catalogue's lead, for a research
 * report with sources), and its topic (the file it is named by, or that it is a research note).
 */
export function reportRow(note, entry) {
  const lead = entry.lead
    ? entry.lead.length > SUMMARY
      ? `${entry.lead.slice(0, SUMMARY - 1).trimEnd()}…`
      : entry.lead
    : undefined;
  const topic = (note.path ?? "").startsWith("research_notes/")
    ? "Research note"
    : (note.name.split("/").pop() ?? note.name).replace(/\.md$/i, "");
  return { title: entry.title, lead, topic };
}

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
