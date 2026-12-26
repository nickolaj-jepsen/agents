// A report's sources: which notes they are, the way back from one to its report, and how a source in
// the research format is laid out. Without Herdr: a spec imports it as is.
import { sourceTopicOf, topicOf } from "@agents/notes/catalog.ts";
import { type Heading, type Section, nameOf } from "./contents.pure.ts";

export interface SourceNote {
  id: string;
  name: string;
  path?: string;
  type?: string;
  title?: string;
}

export interface SourceGroup<N extends SourceNote = SourceNote> {
  label?: string;
  notes: readonly N[];
  isMemory?: boolean;
  isArtifact?: boolean;
}

export interface SourceLink<N extends SourceNote = SourceNote> {
  note: N;
  current: boolean;
}

export interface SourceLinks<N extends SourceNote = SourceNote> {
  report: N | undefined;
  sources: SourceLink<N>[];
}

export interface ContentsRow<N extends SourceNote = SourceNote> {
  id: string;
  label: string;
  current?: boolean;
  note: N;
}

export interface ContentsGroupSection<N extends SourceNote = SourceNote> {
  title: string;
  rows: ContentsRow<N>[];
}

export type HeadingRef = Pick<Heading, "id" | "level" | "text">;

const allNotes = <N extends SourceNote>(groups: readonly SourceGroup<N>[]): N[] =>
  groups.flatMap((group) => group.notes);

/** The notes of type `source` filed under the topic of `report`, in name order. */
export function sourcesOf<N extends SourceNote>(
  groups: readonly SourceGroup<N>[],
  report: Pick<SourceNote, "name" | "path">,
): N[] {
  const topic = topicOf(report.path ?? report.name);
  return allNotes(groups)
    .filter((note) => note.type === "source" && sourceTopicOf(note.path ?? "") === topic)
    .sort((a, b) => (a.path ?? a.name).localeCompare(b.path ?? b.name));
}

/**
 * Every report topic's sources, from one pass over the notes: `sourcesOf` for all the reports of a
 * snapshot, not one scan of every note for each.
 */
export function sourcesByTopic<N extends SourceNote>(
  groups: readonly SourceGroup<N>[],
): Map<string | undefined, N[]> {
  const out = new Map<string | undefined, N[]>();
  for (const note of allNotes(groups)) {
    if (note.type !== "source") continue;
    const topic = sourceTopicOf(note.path ?? "");
    const list = out.get(topic);
    if (list) list.push(note);
    else out.set(topic, [note]);
  }
  for (const list of out.values())
    list.sort((a, b) => (a.path ?? a.name).localeCompare(b.path ?? b.name));
  return out;
}

/** The report a source belongs to, if the store holds it. */
export function reportOf<N extends SourceNote>(
  groups: readonly SourceGroup<N>[],
  source: Pick<SourceNote, "path">,
): N | undefined {
  const topic = sourceTopicOf(source.path ?? "");
  return topic === undefined
    ? undefined
    : allNotes(groups).find((note) => note.type === "report" && topicOf(note.path ?? "") === topic);
}

/**
 * What the contents panel lists for a source: its report, and the report's sources with `source`
 * marked. A source with no report in the store lists the sources filed under the same topic.
 */
export function sourceLinks<N extends SourceNote>(
  groups: readonly SourceGroup<N>[],
  note: N,
): SourceLinks<N> {
  const report = note.type === "source" ? reportOf(groups, note) : note;
  const sources = report
    ? sourcesOf(groups, report)
    : allNotes(groups).filter(
        (other) =>
          other.type === "source" &&
          sourceTopicOf(other.path ?? "") === sourceTopicOf(note.path ?? ""),
      );
  return {
    report: note.type === "source" ? report : undefined,
    sources: sources.map((s) => ({ note: s, current: s.id === note.id })),
  };
}

const TAKEAWAY = "takeaway";
const GAPS = "gaps";
const wordOf = (heading: Pick<Heading, "text">): string => heading.text.trim().toLowerCase();

/** Whether the note has a `### Takeaway` and a `### Gaps`: a source in the research format. */
export const sourceFormat = (headings: readonly Pick<Heading, "level" | "text">[]): boolean =>
  headings.some((h) => h.level === 3 && wordOf(h) === TAKEAWAY) &&
  headings.some((h) => h.level === 3 && wordOf(h) === GAPS);

/**
 * `sections` (from `sectionsOf`) in the order a source is read: under each heading of level 1 or 2 (a
 * question), its Takeaway and then its Gaps, then the rest of it in the order written. The same
 * sections come back, moved; a note without the format comes back as it was.
 */
export function arrangeSource<S extends Pick<Section, "id">>(
  sections: S[],
  headings: readonly HeadingRef[],
): S[] {
  if (!sourceFormat(headings)) return sections;
  const levelOf = new Map(headings.map((h) => [h.id, h]));
  // A block is a section of level 3 or more and the deeper ones under it; a question is a block of its own.
  const blocks: { heading: HeadingRef | undefined; parts: S[] }[] = [];
  for (const section of sections) {
    const heading = section.id ? levelOf.get(section.id) : undefined;
    const last = blocks[blocks.length - 1];
    if (last?.heading && last.heading.level >= 3 && heading && heading.level > last.heading.level)
      last.parts.push(section);
    else blocks.push({ heading, parts: [section] });
  }
  const out: S[] = [];
  let rest: S[] = [];
  let takeaway: S[] = [];
  let gaps: S[] = [];
  const flush = () => {
    out.push(...takeaway, ...gaps, ...rest);
    rest = [];
    takeaway = [];
    gaps = [];
  };
  for (const block of blocks) {
    const heading = block.heading;
    const level = heading?.level;
    if (heading === undefined || level === undefined || level <= 2) {
      flush();
      out.push(...block.parts);
    } else if (level === 3 && wordOf(heading) === TAKEAWAY) takeaway.push(...block.parts);
    else if (level === 3 && wordOf(heading) === GAPS) gaps.push(...block.parts);
    else rest.push(...block.parts);
  }
  flush();
  return out;
}

/** Whether a section is a source's Takeaway or Gaps, which the reader sets off. */
export const isDigest = (heading: Pick<Heading, "level" | "text"> | null | undefined): boolean =>
  heading != null && heading.level === 3 && [TAKEAWAY, GAPS].includes(wordOf(heading));

/**
 * The groups a report or source adds to the contents panel: "Report" (a source's way back) and
 * "Sources" (the report's, with the open one `current`). A report with no sources has none.
 * `titleOf(note)` is the title the catalogue has read, if any.
 */
export function contentsGroups<N extends SourceNote>(
  groups: readonly SourceGroup<N>[],
  note: N,
  titleOf: (note: N) => string | undefined = () => undefined,
): ContentsGroupSection<N>[] {
  const { report, sources } = sourceLinks(groups, note);
  const label = (n: N): string => nameOf({ ...n, title: titleOf(n) ?? n.title });
  const out: ContentsGroupSection<N>[] = [];
  if (report)
    out.push({
      title: "Report",
      rows: [{ id: `notes-contents-report-${report.id}`, label: label(report), note: report }],
    });
  if (sources.length)
    out.push({
      title: "Sources",
      rows: sources.map((s) => ({
        id: `notes-contents-source-${s.note.id}`,
        label: label(s.note),
        current: s.current,
        note: s.note,
      })),
    });
  return out;
}
