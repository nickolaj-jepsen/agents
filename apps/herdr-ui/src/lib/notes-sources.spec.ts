import { expect, test } from "vitest";
import { headingsOf, sectionsOf } from "../mods/notes/readers/contents.pure.js";
import { definitionsOf, withDefinitions } from "../mods/notes/readers/refs.pure.js";
import {
  arrangeSource,
  reportOf,
  sourceLinks,
  contentsGroups,
  sourceFormat,
  sourcesOf,
} from "../mods/notes/readers/source.pure.js";
import { readingTime, reportRow } from "../mods/notes/lists/reports.pure.js";
import { outlineOf } from "../mods/notes/readers/outline.pure.js";

// A report's sources: which notes they are, how one opens, links that resolve although a note is
// drawn a section at a time, and the reading time on a report's row. All without Herdr.

type N = { id: string; name: string; path: string; type: string; kind: string; at: number };
const note = (path: string, type: string, at = 1): N => ({
  id: `store:${path}`,
  name: path.split("/").pop()!,
  path,
  type,
  kind: "markdown",
  at,
});
const report = note("reports/Tidal power.md", "report");
const other = note("reports/Wind.md", "report");
const a = note("research_notes/Tidal power/b_costs.md", "source");
const b = note("research_notes/Tidal power/a_sites.md", "source");
const stray = note("research_notes/Wind/x.md", "source");
const groups = [
  { label: "reports", notes: [report, other] },
  { label: "research_notes", notes: [a, b, stray] },
];

test("a report's sources are the source notes filed under its topic, in name order", () => {
  expect(sourcesOf(groups, report).map((n) => n.id)).toEqual([b.id, a.id]);
  expect(sourcesOf(groups, other).map((n) => n.id)).toEqual([stray.id]);
  expect(sourcesOf(groups, note("reports/None.md", "report"))).toEqual([]);
});

test("a source finds its way back to the report, and a report with none has no group", () => {
  expect(reportOf(groups, a)?.id).toBe(report.id);
  expect(reportOf([{ label: "r", notes: [a] }], a)).toBeUndefined();
  const links = sourceLinks(groups, a);
  expect(links.report?.id).toBe(report.id);
  expect(links.sources.map((s) => [s.note.id, s.current])).toEqual([
    [b.id, false],
    [a.id, true],
  ]);
  expect(sourceLinks(groups, note("reports/None.md", "report")).sources).toEqual([]);
});

test("the panel lists a report's sources, a source's report and sources, and nothing for a report with none", () => {
  const sourcesOnly = contentsGroups(groups, report);
  expect(sourcesOnly.map((g) => g.title)).toEqual(["Sources"]);
  expect(contentsGroups(groups, note("reports/None.md", "report"))).toEqual([]);
  const back = contentsGroups(groups, a, (n) => (n.id === a.id ? "Costs" : undefined));
  expect(back.map((g) => g.title)).toEqual(["Report", "Sources"]);
  expect(back[0]!.rows[0]!.label).toBe("Tidal power");
  expect(back[1]!.rows.map((r) => [r.label, Boolean(r.current)])).toEqual([
    ["a_sites", false],
    ["Costs", true],
  ]);
});

const SOURCE = [
  "# Tidal sites",
  "",
  "Scope line.",
  "",
  "## 1. Which coasts have the range?",
  "",
  "Lead words.",
  "",
  "### Cited Findings",
  "- finding one",
  "",
  "### Inferences",
  "- inference",
  "",
  "### Takeaway",
  "The takeaway words.",
  "",
  "### Gaps",
  "- a gap",
  "",
  "## 2. What does it cost?",
  "",
  "### Cited Findings",
  "- cost finding",
  "",
  "### Takeaway",
  "Second takeaway.",
  "",
  "### Gaps",
  "Second gap.",
  "",
].join("\n");

test("a source with Takeaway and Gaps opens question, takeaway, gaps, then the rest; nothing is dropped", () => {
  expect(sourceFormat(headingsOf(SOURCE))).toBe(true);
  const sections = sectionsOf(SOURCE);
  const arranged = arrangeSource(sections, headingsOf(SOURCE));
  expect(arranged.map((s: { id: string | null }) => s.id)).toEqual([
    "tidal-sites",
    "1-which-coasts-have-the-range",
    "takeaway",
    "gaps",
    "cited-findings",
    "inferences",
    "2-what-does-it-cost",
    "takeaway-1",
    "gaps-1",
    "cited-findings-1",
  ]);
  expect(
    arranged
      .map((s: { text: string }) => s.text)
      .sort()
      .join(""),
  ).toBe(
    sections
      .map((s) => s.text)
      .sort()
      .join(""),
  );
});

test("a source without them is plain Markdown, in its own order", () => {
  const plain = "# T\n\n## A\n\ntext\n\n### Takeaway\nonly this\n";
  expect(sourceFormat(headingsOf(plain))).toBe(false);
  expect(arrangeSource(sectionsOf(plain), headingsOf(plain))).toEqual(sectionsOf(plain));
  expect(sourceFormat(headingsOf("no headings"))).toBe(false);
});

test("the outline of an arranged note lists its headings in the order they are drawn", () => {
  const out = outlineOf(SOURCE, arrangeSource);
  expect(out.headings.map((h: { id: string }) => h.id).slice(0, 4)).toEqual([
    "tidal-sites",
    "1-which-coasts-have-the-range",
    "takeaway",
    "gaps",
  ]);
  expect(out.sections.map((s: { id: string | null }) => s.id).slice(2, 4)).toEqual([
    "takeaway",
    "gaps",
  ]);
});

const REFS = [
  "# Doc",
  "",
  "See [the spec][1] and [other] here.",
  "",
  "## Second",
  "",
  "Again [the spec][1], and [Other][], and [^note], and [not defined].",
  "",
  "```md",
  "[fenced][2]",
  "[2]: https://fenced.example",
  "```",
  "",
  "## Third",
  "",
  "No links.",
  "",
  "[1]: https://one.example",
  "[other]: https://other.example 'Other'",
  "[^note]: a footnote",
  "",
].join("\n");

test("a section's view gets the definitions it uses, and no other", () => {
  const defs = definitionsOf(REFS);
  expect([...defs.keys()]).toEqual(["1", "other"]);
  const sections = withDefinitions(sectionsOf(REFS));
  expect(sections[0].text).toContain("[1]: https://one.example");
  expect(sections[0].text).toContain("[other]: https://other.example");
  // The second section uses both, by `[Other][]` too; the fenced one is code, so 2 is not defined.
  expect(sections[1].text).toContain("[1]: https://one.example");
  expect(sections[1].text).toContain("[other]: https://other.example");
  expect(sections[1].text).not.toContain("https://fenced.example\n\n");
  expect(sections[1].text.match(/https:\/\/fenced\.example/g)).toHaveLength(1);
  // The third holds the definitions itself and uses none: nothing is added, so nothing is drawn twice.
  expect(sections[2].text).toBe(sectionsOf(REFS)[2].text);
  expect(sections[2].text.match(/\[1\]:/g)).toHaveLength(1);
  // A footnote is not a link definition and is left where it is.
  expect(sections[0].text).not.toContain("[^note]:");
  expect(sections[1].text).not.toContain("[^note]:");
});

test("a note without reference links, or with only definitions in code, comes back as it was", () => {
  const plain = sectionsOf("# A\n\ntext [x](https://x.example)\n");
  expect(withDefinitions(plain)).toEqual(plain);
  const code = sectionsOf("# A\n\n```\n[1]: https://c.example\n```\n\n# B\n\n[1]\n");
  expect(withDefinitions(code)).toEqual(code);
});

test("drawn text is cleaned: control characters in a section are made visible", () => {
  const out = outlineOf("# A\n\nx\u001b[31my\r\nz\n");
  expect(out.sections[0]!.text).not.toContain("\u001b");
  expect(out.sections[0]!.text).not.toContain("\r");
});

test("reading time is from the words, and a row with no text yet has none", () => {
  expect(readingTime(undefined)).toBeUndefined();
  expect(readingTime("")).toBeUndefined();
  expect(readingTime("few words")).toBe("1 min");
  expect(readingTime(Array(2300).fill("w").join(" "))).toBe("10 min");
  const entry = { title: "T", lead: undefined, type: "report" };
  expect(reportRow(report, entry, Array(460).fill("w").join(" ")).time).toBe("2 min");
  expect(reportRow(report, entry, undefined).time).toBeUndefined();
  expect(reportRow(report, entry, undefined).topic).toBe("Tidal power");
});

test("the summary stays for a research report with sources, and its words are cleaned", () => {
  const entry = { title: "T", lead: "Summary\u001b[0m here", type: "report" };
  const row = reportRow(report, entry, "x");
  expect(row.lead).toBe("Summary�[0m here");
  expect(reportRow(report, { ...entry, lead: undefined }, "x").lead).toBeUndefined();
});
