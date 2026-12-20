import { expect, test } from "vitest";
import { describe as entryOf, fileTitle, sourceTopics, typeOf, TYPES } from "./catalog.ts";
import { MAX_READ_BYTES } from "./hand.ts";

// What the catalogue makes of a note: its type from where it is, its title from its heading.
// Every fixture here is invented.

const sources = sourceTopics([
  "reports/Tide tables.md",
  "research_notes/Tide tables/harbour_gauges.md",
  "research_notes/loose-finding.md",
]);

test("each place in the store gives its type", () => {
  expect(typeOf("plans/harbour/HANDOFF.md")).toBe("plan");
  expect(typeOf("plans/quick-fix.md")).toBe("plan");
  expect(typeOf("reports/Tide tables.md")).toBe("report");
  expect(typeOf("research_notes/Tide tables/harbour_gauges.md")).toBe("source");
  expect(typeOf("research_notes/loose-finding.md")).toBe("report");
  expect(typeOf("ideas/harbour-ideas.md")).toBe("idea");
  expect(typeOf("findings/harbour-friction.md")).toBe("finding");
  expect(typeOf("docfix/readme--the-port-is-wrong.md")).toBe("fix");
  expect(typeOf("spikes/gauge-probe/notes.md")).toBe("note");
  expect(typeOf("loose.md")).toBe("note");
  expect(typeOf("MEMORY.md", { memory: true })).toBe("memory");
  expect(typeOf("plan.md", { artifact: true })).toBe("artifact");
  // Every type has a name a filter can offer.
  expect(TYPES.map((entry) => entry.type).sort()).toEqual(
    ["artifact", "fix", "finding", "idea", "memory", "note", "plan", "report", "source"].sort(),
  );
});

test("a plan, an idea, a finding and a note are called by their first heading", () => {
  expect(entryOf("plans/harbour/HANDOFF.md", "# Harbour gauges: handoff\n\n## Goal\n")).toEqual({
    type: "plan",
    title: "Harbour gauges: handoff",
  });
  expect(entryOf("ideas/x.md", "Intro line\n\n## Ideas for the *harbour*\n\n### 1. One\n")).toEqual(
    { type: "idea", title: "Ideas for the harbour" },
  );
  expect(entryOf("findings/x.md", "# Friction in `gauge` reads\n").title).toBe(
    "Friction in gauge reads",
  );
  expect(entryOf("spikes/probe.md", '---\ntitle: "Probe notes"\n---\n# Other\n').title).toBe(
    "Probe notes",
  );
  expect(entryOf("MEMORY.md", "# Memory index\n", { memory: true })).toEqual({
    type: "memory",
    title: "Memory index",
  });
});

test("a heading inside a code fence is not the title", () => {
  const text = "```md\n# Not this\n```\n\n# The real title\n";
  expect(entryOf("plans/p.md", text).title).toBe("The real title");
});

test("a research report with sources has its first paragraph as its lead; one without has none", () => {
  const report =
    "# Tides are mostly predictable\n\nGauges agree within a hand's width.\nMostly.\n\n## Detail\n";
  expect(entryOf("reports/Tide tables.md", report, { sources })).toEqual({
    type: "report",
    title: "Tides are mostly predictable",
    lead: "Gauges agree within a hand's width. Mostly.",
  });
  expect(entryOf("reports/Other.md", report, { sources })).toEqual({
    type: "report",
    title: "Tides are mostly predictable",
  });
  expect(entryOf("research_notes/Tide tables/harbour_gauges.md", "# Gauges\n\nText\n").type).toBe(
    "source",
  );
});

test("a doc fix is titled by its file, with its claim as the lead", () => {
  const fix = [
    "---",
    "id: readme--the-port-is-wrong",
    "target: README.md:12",
    "kind: wrong",
    "status: open",
    "---",
    "",
    "The harbour port is 8080, not 80.",
    "",
    "## Evidence",
    "",
    "Seen in the config.",
  ].join("\n");
  expect(entryOf("docfix/readme--the-port-is-wrong.md", fix)).toEqual({
    type: "fix",
    title: "Fix README.md:12",
    lead: "The harbour port is 8080, not 80.",
    target: "README.md:12",
  });
});

test("an empty note, an unreadable one and one over the read limit are called by their file name", () => {
  expect(entryOf("plans/empty-plan.md", "")).toEqual({ type: "plan", title: "empty-plan" });
  // A broken link, or a file gone between the listing and the read: nothing was read.
  expect(entryOf("ideas/dangling.md", undefined)).toEqual({ type: "idea", title: "dangling" });
  const huge = `# A heading never shown\n${"x".repeat(MAX_READ_BYTES + 1)}`;
  expect(entryOf("reports/Huge report.md", huge, { sources })).toEqual({
    type: "report",
    title: "Huge report",
  });
  expect(entryOf("notes.md", "No heading at all, only words.\n").title).toBe("notes");
});

test("a heading with control characters is drawn without them", () => {
  const entry = entryOf("plans/p.md", "# Harbour\u001b[31m red\u0007 \u0085gauges\r\n");
  expect(entry.title).toBe("Harbour [31m red gauges");
  expect(entry.title).not.toMatch(/[\u0000-\u001F\u007F-\u009F]/);
  expect(fileTitle("plans/bad\u0007name.md")).toBe("bad name");
});

test("bidi controls and zero-width characters never reach a title, a lead or a target", () => {
  const evil = "Plan \u202Egnirts\u202C \u2066x\u2069 hid\u200Bden";
  const entry = entryOf("reports/Tide tables.md", `# ${evil}\n\n${evil}\n`, { sources });
  expect(entry.title).toBe("Plan gnirts x hidden");
  expect(entry.lead).toBe("Plan gnirts x hidden");
  const fix = entryOf("docfix/a.md", `---\ntarget: src/a\u202E.ts:3\n---\nSays \u200Bthis.\n`);
  expect(fix.target).toBe("src/a.ts:3");
  expect(fix.lead).toBe("Says this.");
});

test("a line of 16 KB of untrusted text is read in a bounded time", () => {
  const long = `# ${"a ".repeat(4000)}${" ".repeat(6000)}x\n\n${"[".repeat(8000)}\n`;
  const started = Date.now();
  const entry = entryOf("reports/Tide tables.md", long.slice(0, 16 * 1024), { sources });
  expect(Date.now() - started).toBeLessThan(200);
  expect(entry.title.length).toBeLessThanOrEqual(200);
});
