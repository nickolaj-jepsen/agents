// An invented store rich enough to draw every Notes tab and reader mode: what the states spec
// and its screenshots use. Nothing here is a real note.
import { serialize, type Suggestion } from "@agents/docfix/docfix.ts";

const STAMP = "2026-12-10T10:00:00.000Z";
const fix = (name: string, over: Partial<Suggestion>): [string, string] => [
  `docfix/${name}.md`,
  serialize({
    id: name,
    target: "docs/a.md",
    kind: "missing",
    claim: "A gap",
    status: "open",
    created: STAMP,
    updated: STAMP,
    dismissed: "",
    sessions: ["claude:1"],
    evidence: [{ at: STAMP, session: "claude:1", text: "The page never says so." }],
    ...over,
  }),
];

const table = (rows: string[]) =>
  ["## Items", "", "| ID | Status | Commits | Findings |", "|---|---|---|---|", ...rows, ""].join(
    "\n",
  );

const words = (n: number, seed = "lantern") =>
  Array.from({ length: n }, (_, i) => `${seed}${i % 7}`).join(" ");

/** The sources of one report, each with a takeaway and a gap. */
const source = (title: string) =>
  [
    `# ${title}`,
    "",
    "## 1. What is known?",
    "",
    "### Cited Findings",
    "- the harbour keeps a log",
    "",
    "### Takeaway",
    "The log is complete for the last decade.",
    "",
    "### Gaps",
    "- nothing before 1990",
    "",
  ].join("\n");

export const RICH: Record<string, string> = {
  "plans/harbour-lights/HANDOFF.md":
    "# Harbour lights\n\n### 1 Wire the pier (hard)\n\n### 2 Test the wiring\n",
  "plans/harbour-lights/PROGRESS.md": [
    "# Progress: harbour lights",
    "",
    table(["| 1 | done | `a1b2c3d` | ok |", "| 2 | parked | | |", "| 3 | todo | | |"]),
    "## For the owner",
    "",
    "- Q1 (2026-12-09) May the pier stay dark during the festival? Options (a) yes (b) no.",
    "- Q2 (2026-12-10) Which buoy colour do we use?",
    "",
    "## Surprises",
    "",
  ].join("\n"),
  "plans/buoy-paint/HANDOFF.md": "# Buoy paint\n\n### 1 Mix the paint\n\n### 2 Paint\n",
  "plans/buoy-paint/PROGRESS.md": [
    "# Progress: buoy paint",
    "",
    table(["| 1 | done | `c3d4e5f` | ok |", "| 2 | in flight | | |"]),
  ].join("\n"),
  "plans/tide-tables/HANDOFF.md": "# Tide tables\n\nWritten, not started.\n",
  "plans/net-mending/REQUIREMENTS.md": "# Net mending\n\nWhat is wanted.\n",
  "plans/rope-sizes/PLAN.md": "# Rope sizes\n\nA draft.\n",
  "plans/old-moorings/HANDOFF.md": "# Old moorings\n\n### 1 Survey\n",
  "plans/old-moorings/PROGRESS.md": [
    "# Progress: old moorings",
    "",
    table(["| 1 | done | `0a0a0a0` | ok |"]),
  ].join("\n"),
  "reports/pier-survey.md": `# The pier survey\n\n${words(220)} and more words follow.\n\n## What we found\n\n${words(120, "pier")}\n\n## Conclusion\n\n${words(60, "end")}\n`,
  "reports/boat-census.md": `# A census of the boats in the harbour, counted twice over a long week\n\n${words(150, "boat")}\n`,
  "research_notes/tides.md": `# Tides explained\n\nThe tide moves twice a day and the research behind it is in the sources, which agree on most points.\n\n## Findings\n\n${words(200, "tide")}\n`,
  "research_notes/tides/almanac.md": source("The almanac"),
  "research_notes/tides/gauge-readings.md": source("Gauge readings"),
  "ideas/harbour.md": [
    "# Ideas: harbour lights (a parenthesis)",
    "",
    "### 1. Light the north pier",
    "",
    "- Basis: the pier is dark",
    "- Size: M · Next: build",
    "- Status: picked 2026-11-02",
    "",
    "### 2. Paint the buoys a colour that can be seen from far away at dusk",
    "",
    "- Size: S",
    "",
    "### 3. Count the boats",
    "",
    "- Size: L",
    "",
    "### 4. Ring a bell at low tide",
    "",
    "- Size: S",
    "",
  ].join("\n"),
  "findings/sea-friction.md": [
    "# Findings: sea friction",
    "",
    "### 1. Ropes fray at the cleat",
    "",
    "- Evidence: the third mooring",
    "- Fix: a sleeve",
    "- Size: M",
    "",
    "### 2. Gulls steal the bait",
    "",
    "- Size: S",
    "",
  ].join("\n"),
  ...Object.fromEntries([
    fix("secret-rotation", {
      target: "docs/secret-rotation.md",
      kind: "missing",
      claim:
        "Verify the login and access to both private package manifests with the deployed token before revoking the old one; successful restarts can silently use cached credentials.",
    }),
    fix("agents-md", {
      target: "AGENTS.md",
      kind: "wrong",
      claim:
        "The smoke test command passes multiword prompts on stdin; the recipe's unquoted ARGS split a quoted prompt.",
    }),
    fix("hosts", {
      target: "docs/hosts.md",
      kind: "stale",
      claim: "A home-class host activates with just switch only on that machine.",
    }),
  ]),
  "workflows/age-native-secrets/notes.md": "# Secrets, natively\n\nA plain note.\n",
  "workflows/age-native-secrets/triage.md": "# Triage\n\nAnother plain note.\n",
  "spikes/pier.md": "# Pier spike\n\nA short spike.\n",
  "loose-thoughts.md": "# Loose thoughts\n\nA file at the store's root.\n",
  "page.html": "<html><body><h1>An HTML note</h1></body></html>\n",
};

/** Claude Code's memory of the repository: one file, shown read-only beside the store. */
export const MEMORY: Record<string, string> = {
  "worktree-guard.md": "---\nname: worktree guard\n---\n\nRun git standalone in a worktree.\n",
};

/** A note over 256 KB, which the tab names and does not read. */
export const HUGE = `# Huge\n\n${"x".repeat(270 * 1024)}\n`;
