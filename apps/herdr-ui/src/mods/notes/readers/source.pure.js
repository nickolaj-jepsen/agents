// A report's sources: which notes they are, the way back from one to its report, and how a source in
// the research format is laid out. Without Herdr: a spec imports it as is.
import { sourceTopicOf, topicOf } from "@agents/notes/catalog.ts";
import { nameOf } from "./contents.pure.js";

const allNotes = (groups) => groups.flatMap((group) => group.notes);

/**
 * The notes of type `source` filed under the topic of `report`, in name order.
 * @param {any[]} groups
 * @param {any} report
 * @returns {any[]}
 */
export function sourcesOf(groups, report) {
  const topic = topicOf(report.path ?? report.name);
  return allNotes(groups)
    .filter((note) => note.type === "source" && sourceTopicOf(note.path ?? "") === topic)
    .sort((a, b) => (a.path ?? a.name).localeCompare(b.path ?? b.name));
}

/**
 * Every report topic's sources, from one pass over the notes: `sourcesOf` for all the reports of a
 * snapshot, not one scan of every note for each.
 * @param {any[]} groups
 * @returns {Map<string | undefined, any[]>} topic -> its sources, in name order
 */
export function sourcesByTopic(groups) {
  const out = new Map();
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

/**
 * The report a source belongs to, if the store holds it.
 * @param {any[]} groups
 * @param {any} source
 */
export function reportOf(groups, source) {
  const topic = sourceTopicOf(source.path ?? "");
  return topic === undefined
    ? undefined
    : allNotes(groups).find((note) => note.type === "report" && topicOf(note.path ?? "") === topic);
}

/**
 * What the contents panel lists for a source: its report, and the report's sources with `source`
 * marked. A source with no report in the store lists the sources filed under the same topic.
 * @returns {{ report: any, sources: { note: any, current: boolean }[] }}
 */
export function sourceLinks(groups, note) {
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
const wordOf = (heading) => heading.text.trim().toLowerCase();

/** Whether the note has a `### Takeaway` and a `### Gaps`: a source in the research format. */
export const sourceFormat = (headings) =>
  headings.some((h) => h.level === 3 && wordOf(h) === TAKEAWAY) &&
  headings.some((h) => h.level === 3 && wordOf(h) === GAPS);

/**
 * `sections` (from `sectionsOf`) in the order a source is read: under each heading of level 1 or 2 (a
 * question), its Takeaway and then its Gaps, then the rest of it in the order written. The same
 * sections come back, moved; a note without the format comes back as it was.
 */
export function arrangeSource(sections, headings) {
  if (!sourceFormat(headings)) return sections;
  const levelOf = new Map(headings.map((h) => [h.id, h]));
  // A block is a section of level 3 or more and the deeper ones under it; a question is a block of its own.
  const blocks = [];
  for (const section of sections) {
    const heading = section.id ? levelOf.get(section.id) : undefined;
    const last = blocks[blocks.length - 1];
    if (last?.heading && last.heading.level >= 3 && heading && heading.level > last.heading.level)
      last.parts.push(section);
    else blocks.push({ heading, parts: [section] });
  }
  const out = [];
  let rest = [];
  let takeaway = [];
  let gaps = [];
  const flush = () => {
    out.push(...takeaway, ...gaps, ...rest);
    rest = [];
    takeaway = [];
    gaps = [];
  };
  for (const block of blocks) {
    const level = block.heading?.level;
    if (level === undefined || level <= 2) {
      flush();
      out.push(...block.parts);
    } else if (level === 3 && wordOf(block.heading) === TAKEAWAY) takeaway.push(...block.parts);
    else if (level === 3 && wordOf(block.heading) === GAPS) gaps.push(...block.parts);
    else rest.push(...block.parts);
  }
  flush();
  return out;
}

/** Whether a section is a source's Takeaway or Gaps, which the reader sets off. */
export const isDigest = (heading) =>
  Boolean(heading) && heading.level === 3 && [TAKEAWAY, GAPS].includes(wordOf(heading));

/**
 * The groups a report or source adds to the contents panel: "Report" (a source's way back) and
 * "Sources" (the report's, with the open one `current`). A report with no sources has none.
 * `titleOf(note)` is the title the catalogue has read, if any.
 * @param {any[]} groups
 * @param {any} note
 * @param {(note: any) => string | undefined} [titleOf]
 * @returns {{ title: string, rows: { id: string, label: string, current?: boolean, note: any }[] }[]}
 */
export function contentsGroups(groups, note, titleOf = (_note) => undefined) {
  const { report, sources } = sourceLinks(groups, note);
  /** @param {any} n */
  const label = (n) => nameOf({ ...n, title: titleOf(n) ?? n.title });
  const out = [];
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
