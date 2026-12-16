// What a search over every note finds and how it is shown, without Herdr. A job goes through the
// store's notes a slice at a time (`controller.js` runs it), matching each on its path, its title,
// its claim and its text, as the catalogue read them; the view groups what it has by kind.
import { clean } from "@agents/notes/clean.ts";
import { TYPES } from "@agents/notes/catalog.ts";

/** Characters of a matching line a result shows: what fits a row of the narrowest panel. */
export const SNIPPET = 56;
/** Milliseconds a slice of the search may take before it lets Herdr draw. */
export const SLICE = 8;

/** The words searched for: plain text, matched without regard to case, never a pattern. */
export const needleOf = (query) => query.trim().toLowerCase();

/**
 * The line of `text` around a match at `at`, cut to `width` characters with the match in view.
 */
export function snippetOf(text, at, length, width = SNIPPET) {
  const start = text.lastIndexOf("\n", at) + 1;
  const end = text.indexOf("\n", at + length);
  const line = clean(text.slice(start, end < 0 ? undefined : end));
  const row = line.trim();
  if (row.length <= width) return row;
  // The match's place in the row as it is drawn: the indent `trim()` took off is not a column.
  const match = Math.max(0, at - start - (line.length - line.trimStart().length));
  // A needle longer than the row's width starts the view at its own start.
  const from = Math.max(0, Math.min(match, match - Math.floor((width - length) / 2)));
  return `${from > 0 ? "…" : ""}${row.slice(from, from + width)}${
    from + width < row.length ? "…" : ""
  }`;
}

/**
 * The `[start, end)` ranges of `needle` (lower case) in `text`, in order, without overlap. A text
 * whose lower case has another length would put every later range off: it is searched as it is.
 */
export function rangesOf(text, needle) {
  if (!needle || !text) return [];
  const lower = text.toLowerCase();
  const hay = lower.length === text.length ? lower : text;
  const ranges = [];
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length))
    ranges.push({ start: at, end: at + needle.length });
  return ranges;
}

/** Where `needle` (lower case) first is in `text`, as an offset into `text` itself, or -1. */
export function firstOf(text, needle) {
  return rangesOf(text, needle)[0]?.start ?? -1;
}

const PLURAL = {
  plan: "Plans",
  report: "Reports",
  source: "Sources",
  idea: "Ideas",
  finding: "Findings",
  fix: "Doc fixes",
  note: "Notes",
  memory: "Memory",
};

/** A new search over `query` of the store's revision `rev`. */
export const newJob = (query, key, rev) => ({
  query,
  key,
  rev,
  hits: [],
  // Notes looked at; the ones that could not be read are looked at by name only and counted in `left`.
  scanned: 0,
  left: 0,
  reading: 0,
  total: 0,
  held: false,
  done: false,
  stamp: 0,
});

/**
 * Looks at one note and adds a hit when its path, title, claim or text holds `needle`. A title or
 * name match ranks before a match in the text only.
 * @param {{ hits: object[], scanned: number, left: number, held: boolean, stamp: number }} job
 * @param {{ id: string, name: string, path?: string }} note
 * @param {{ needle: string, entry: { title: string, lead?: string }, text?: string, status: string }} look
 */
export function scanNote(job, note, { needle, entry, text, status }) {
  job.scanned += 1;
  if (status === "large" || status === "failed") {
    job.left += 1;
    job.held = true;
  }
  const path = note.path ?? note.name;
  const named = path.toLowerCase().includes(needle) || entry.title.toLowerCase().includes(needle);
  const at = text === undefined ? -1 : firstOf(text, needle);
  const claim = entry.lead && firstOf(entry.lead, needle) >= 0 ? entry.lead : undefined;
  if (!named && at < 0 && !claim) return;
  const snippet =
    at >= 0
      ? snippetOf(text, at, needle.length)
      : claim
        ? snippetOf(claim, firstOf(claim, needle), needle.length)
        : undefined;
  job.hits.push({
    note,
    path,
    where: named ? "name" : "content",
    snippet,
    ranges: snippet ? rangesOf(snippet, needle) : [],
  });
  job.stamp += 1;
}

/**
 * The job's hits as groups by kind, in the catalogue's order, each with its count: a title or name
 * match before a match in the text, the newest first.
 * @param {{ hits: { note: { id: string, at: number, type?: string }, path: string, where: string }[] }} job
 * @returns {{ type: string, label: string, rows: { id: string, note: any, hit: any }[] }[]}
 */
export function groupsOfHits(job) {
  const order = (hit) => (hit.where === "name" ? 0 : 1);
  const groups = TYPES.map(({ type, label }) => ({
    type,
    label: PLURAL[type] ?? label,
    rows: job.hits
      .filter((hit) => hit.note.type === type)
      .sort(
        (a, b) =>
          order(a) - order(b) ||
          b.note.at - a.note.at ||
          (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
      )
      .map((hit) => ({ id: hit.note.id, note: hit.note, hit })),
  }));
  return groups.filter((group) => group.rows.length);
}

/** Every row of `groups`, in the order drawn: what the arrow keys walk. */
export const rowsOfGroups = (groups) => groups.flatMap((group) => group.rows);

/** The row a key moves to: down and up through the results, the first when none is chosen. */
export function stepRow(rows, cursor, key) {
  if (!rows.length) return null;
  const at = rows.findIndex((row) => row.id === cursor);
  if (key === "down" || key === "j") return rows[at < 0 ? 0 : Math.min(rows.length - 1, at + 1)].id;
  if (key === "up" || key === "k") return rows[at < 0 ? 0 : Math.max(0, at - 1)].id;
  return null;
}

/** What the strip over the results says, or nothing: still reading, and what was left out. */
export function sayOf(job) {
  const parts = [];
  if (!job.done && job.reading > 0)
    parts.push(`Still reading: ${job.total - job.reading} of ${job.total} notes searched`);
  else if (!job.done) parts.push("Searching…");
  if (job.left > 0)
    parts.push(
      `${job.left} ${job.left === 1 ? "note" : "notes"} left out: unreadable or over 256 KB, matched by name only`,
    );
  return parts.join(". ");
}
