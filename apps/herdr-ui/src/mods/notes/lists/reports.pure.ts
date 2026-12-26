// What the Reports list holds and how its keys walk it, without drawing: a spec imports it as is.

import { clean } from "@agents/notes/clean.ts";
import { cutOf, layoutOf } from "./fit.pure.ts";
import {
  REPORT_AFTER,
  REPORT_GAP,
  REPORT_LINE,
  REPORT_META,
  REPORT_PAD,
  REPORT_SUMMARY,
  REPORT_TITLE_SIZE,
  DETAIL_SIZE,
} from "../ui.ts";

export interface ReportSnapshotNote {
  at: number;
  type?: string;
  kind?: string;
}

export interface ReportSnapshotGroup<N extends ReportSnapshotNote = ReportSnapshotNote> {
  label?: string;
  isMemory?: boolean;
  isArtifact?: boolean;
  notes: readonly N[];
}

export interface ReportSnapshot<N extends ReportSnapshotNote = ReportSnapshotNote> {
  groups?: readonly ReportSnapshotGroup<N>[];
}

export interface ReportNoteRef {
  path?: string;
  name: string;
}

export interface ReportEntry {
  title: string;
  lead?: string;
}

export interface ReportRow {
  title: string;
  titleLines: number;
  lead: string | undefined;
  topic: string;
  time: string | undefined;
}

export interface ReportStepResult<N = unknown> {
  cursor?: string;
  open?: N;
}

/** The width a report's text has in a panel `width` wide: the list's inset and the row's padding. */
export const textWidth = (width: number): number => width - 2 * 10 - 2 * 8;

/**
 * The notes the Reports list holds: every Markdown note the catalogue calls a report (`reports/`,
 * and a research note on its own under `research_notes/`), newest first.
 */
export const reportsOf = <N extends ReportSnapshotNote>(
  snapshot: ReportSnapshot<N> | null | undefined,
): N[] =>
  (snapshot?.groups ?? [])
    .filter((group) => !group.isMemory && !group.isArtifact)
    .flatMap((group) => group.notes)
    .filter((note) => note.type === "report" && note.kind === "markdown")
    .sort((a, b) => b.at - a.at);

/** Lines of a report's summary. */
export const SUMMARY_LINES = 2;

/** Words read a minute. */
const WORDS_PER_MINUTE = 230;

/**
 * How long a note takes to read, "7 min", from its words (a minute at least), or nothing while
 * its text has not arrived or has no words.
 */
export function readingTime(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const words = text.split(/\s+/).filter(Boolean).length;
  return words ? `${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} min` : undefined;
}

/**
 * What a report's row says under its title: its summary (the catalogue's lead, for a research
 * report with sources), its topic (the file it is named by, or that it is a research note), and its
 * reading time from `text`, the text the catalogue has (none until it has it). `width` is the
 * panel's: the title is cut at its second line, and `titleLines` says how many lines it takes.
 */
export function reportRow(
  note: ReportNoteRef,
  entry: ReportEntry,
  text?: string,
  time?: string,
  width = 368,
): ReportRow {
  const lead = entry.lead ? clean(entry.lead) : undefined;
  const topic = (note.path ?? "").startsWith("research_notes/")
    ? "Research note"
    : clean((note.name.split("/").pop() ?? note.name).replace(/\.md$/i, ""));
  const inside = textWidth(width);
  const cut = lead && cutOf(lead, inside, DETAIL_SIZE, SUMMARY_LINES);
  const laid = layoutOf(clean(entry.title), inside, REPORT_TITLE_SIZE, 2, true);
  return {
    title: laid.text,
    titleLines: laid.lines,
    lead: cut || undefined,
    topic,
    time: time ?? readingTime(text),
  };
}

/** A report row's height with its gap below: padding, the title's lines, the summary, the line of facts. */
export const reportSize = (row: Pick<ReportRow, "titleLines" | "lead">, _width = 368): number =>
  2 * REPORT_PAD +
  row.titleLines * REPORT_LINE +
  (row.lead ? REPORT_SUMMARY + REPORT_GAP : 0) +
  REPORT_GAP +
  REPORT_META +
  REPORT_AFTER;

/**
 * A key in the list: the row the cursor moves to, and the note Enter opens.
 * Returns null when the key is not the list's.
 */
export function stepReports<N extends { id: string }>(
  notes: readonly N[],
  cursor: string | null | undefined,
  key: string,
): ReportStepResult<N> | null {
  const at = notes.findIndex((note) => note.id === cursor);
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    if (!notes.length) return {};
    const next = notes[Math.min(notes.length - 1, Math.max(0, at < 0 ? 0 : at + step))];
    return next ? { cursor: next.id } : {};
  }
  if (key === "enter" && at >= 0) {
    const current = notes[at];
    return current ? { open: current } : null;
  }
  return null;
}
