// How the Notes tab presents what the steps read: the repository's name and size, and what the
// search area says. The list itself is a tree (`tree.js`). Pure: `main.js` draws what this answers,
// and the specs hold it.

/** The last part of a path: `/repo/feature` is `feature`, and `/` is `/`. */
export const baseName = (path) => {
  const clean = (path ?? "").replace(/\/+$/, "");
  return clean.split("/").pop() || clean || path || "";
};

/** `1 note`, `12 notes`. */
export const notesLabel = (count) => (count === 1 ? "1 note" : `${count} notes`);

/** The heading over the list: the repository whose store is shown, and how many notes it has. */
export function headingOf(snapshot) {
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
export function searchState(panel, shown) {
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
