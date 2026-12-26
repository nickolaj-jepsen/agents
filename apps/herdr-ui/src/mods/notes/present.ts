// How the Notes tab presents what the steps read: the repository's name and size, and what the
// search area says. The list itself is a tree (`tree.ts`). Pure: `main.ts` draws what this answers,
// and the specs hold it.

export interface HeadingSnapshot {
  repoName?: string | null;
  cwd?: string | null;
  groups?: readonly { notes: readonly unknown[] }[];
}

export interface Heading {
  title: string;
  count: string;
}

export interface SearchHits {
  query: string;
  key: string;
  rev: string;
  hits: readonly unknown[];
  done?: boolean;
  held?: boolean;
  scanned?: number;
}

export interface SearchPanel<H extends SearchHits = SearchHits> {
  query: string;
  hits: H | null;
}

export interface SearchShown {
  key: string;
  rev: string;
}

export type SearchState<H extends SearchHits = SearchHits> =
  | { state: "idle"; query: string }
  | { state: "waiting"; query: string }
  | { state: "looking"; query: string; found?: H }
  | { state: "none"; query: string; held: boolean | undefined; scanned: number | undefined }
  | { state: "found"; query: string; found: H };

/** The last part of a path: `/repo/feature` is `feature`, and `/` is `/`. */
export const baseName = (path: string | null | undefined): string => {
  const clean = (path ?? "").replace(/\/+$/, "");
  return clean.split("/").pop() || clean || path || "";
};

/** `1 note`, `12 notes`. */
export const notesLabel = (count: number): string => (count === 1 ? "1 note" : `${count} notes`);

/** The heading over the list: the repository whose store is shown, and how many notes it has. */
export function headingOf(snapshot: HeadingSnapshot | null | undefined): Heading {
  if (!snapshot) return { title: "Notes", count: "" };
  const title = snapshot.repoName || baseName(snapshot.cwd) || "Notes";
  const notes = (snapshot.groups ?? []).reduce((total, group) => total + group.notes.length, 0);
  return { title, count: notes ? notesLabel(notes) : "" };
}

/**
 * What the search area says: nothing for no query, that it is looking, what it found, or that
 * nothing here holds the words. An answer about another list, or about a list that has moved since,
 * is not an answer here.
 */
export function searchState<H extends SearchHits = SearchHits>(
  panel: SearchPanel<H>,
  shown: SearchShown | null | undefined,
): SearchState<H> {
  const query = panel.query.trim();
  if (!query) return { state: "idle", query };
  if (!shown) return { state: "waiting", query };
  // An answer is about one query, one folder and one revision of its store; a search still
  // running is drawn with what it has found so far.
  const found =
    panel.hits &&
    panel.hits.query === panel.query &&
    panel.hits.key === shown.key &&
    panel.hits.rev === shown.rev
      ? panel.hits
      : null;
  if (!found) return { state: "looking", query };
  if (!found.hits.length) {
    if (found.done === false) return { state: "looking", query, found };
    return { state: "none", query, held: found.held, scanned: found.scanned };
  }
  return { state: "found", query, found };
}
