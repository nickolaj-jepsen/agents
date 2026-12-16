// What the Reports list holds and how its keys walk it, without drawing: a spec imports it as is.

import { clean } from "@agents/notes/clean.ts";
import { cutOf, linesOf } from "./fit.pure.js";
import {
  REPORT_AFTER,
  REPORT_GAP,
  REPORT_LINE,
  REPORT_META,
  REPORT_PAD,
  REPORT_SUMMARY,
  REPORT_TITLE_SIZE,
} from "../ui.js";

/** The width a report's text has in a panel `width` wide: the list's inset and the row's padding. */
export const textWidth = (width) => width - 2 * 10 - 2 * 8 - 2 * REPORT_PAD;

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

/** Characters of a report's summary: two lines of the narrowest panel. */
export const SUMMARY = 76;

/** Words read a minute. */
const WORDS_PER_MINUTE = 230;

/**
 * How long a note takes to read, "7 min", from its words (a minute at least), or nothing while
 * its text has not arrived or has no words.
 * @param {string | undefined} text
 */
export function readingTime(text) {
  if (!text) return undefined;
  const words = text.split(/\s+/).filter(Boolean).length;
  return words ? `${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} min` : undefined;
}

/**
 * What a report's row says under its title: its summary (the catalogue's lead, for a research
 * report with sources), its topic (the file it is named by, or that it is a research note), and its
 * reading time from `text`, the text the catalogue has (none until it has it). `width` is the
 * panel's: the title is cut at its second line, and `titleLines` says how many lines it takes.
 * @param {{ path?: string, name: string }} note
 * @param {{ title: string, lead?: string }} entry
 * @param {string | undefined} [text]
 * @param {string} [time] its reading time, when it was worked out already (`readingTime`)
 * @param {number} [width] the panel's width
 * @returns {{ title: string, titleLines: number, lead: string | undefined, topic: string, time: string | undefined }}
 */
export function reportRow(note, entry, text, time = undefined, width = 368) {
  const lead = entry.lead ? clean(entry.lead) : undefined;
  const cut = lead
    ? lead.length > SUMMARY
      ? `${lead.slice(0, SUMMARY - 1).trimEnd()}…`
      : lead
    : undefined;
  const topic = (note.path ?? "").startsWith("research_notes/")
    ? "Research note"
    : clean((note.name.split("/").pop() ?? note.name).replace(/\.md$/i, ""));
  const inside = textWidth(width);
  const title = cutOf(clean(entry.title), inside, REPORT_TITLE_SIZE, 2);
  return {
    title,
    titleLines: linesOf(title, inside, REPORT_TITLE_SIZE, 2),
    lead: cut,
    topic,
    time: time ?? readingTime(text),
  };
}

/** A report row's height with its gap below: padding, the title's lines, the summary, the line of facts. */
export const reportSize = (row, _width = 368) =>
  2 * REPORT_PAD +
  row.titleLines * REPORT_LINE +
  (row.lead ? REPORT_SUMMARY + REPORT_GAP : 0) +
  REPORT_GAP +
  REPORT_META +
  REPORT_AFTER;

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
