// How the Notes tab presents what the steps read: the repository's name, a note as a file and the
// folders above it, the rows a folder puts on screen, where the keyboard is among them, and what
// the search area says. Pure: `main.js` draws what this answers, and the specs hold it.
/** The last part of a path: `/repo/feature` is `feature`, and `/` is `/`. */
export const baseName = (path) => {
  const clean = (path ?? "").replace(/\/+$/, "");
  return clean.split("/").pop() || clean || path || "";
};

/**
 * A path as a row draws it: the file, and the folders above it. In the list those are the folders
 * below the group's heading, which already names the first one; a search result gives the whole
 * path, so its row says the folder it is in.
 */
export function splitPath(path) {
  const cut = path.lastIndexOf("/");
  if (cut < 0) return { base: path, parent: undefined };
  return { base: path.slice(cut + 1), parent: path.slice(0, cut + 1) };
}

/** `1 note`, `12 notes`. */
export const notesLabel = (count) => (count === 1 ? "1 note" : `${count} notes`);

/** `1 other file`, `2 other files`: a group's files that are no notes. */
const othersLabel = (count) => (count === 1 ? "1 other file" : `${count} other files`);

/** What a folder heading says on its right, and what it says when the pointer rests on it. */
export const groupFacts = (group) => ({
  count: group.notes.length,
  others: group.artefacts,
  tooltip: [notesLabel(group.notes.length), group.artefacts ? othersLabel(group.artefacts) : ""]
    .filter(Boolean)
    .join(" · "),
});

/** The heading over the list: the repository whose store is shown, and how many notes it has. */
export function headingOf(snapshot) {
  if (!snapshot) return { title: "Notes", count: "" };
  const title = snapshot.repoName || baseName(snapshot.cwd) || "Notes";
  const notes = (snapshot.groups ?? []).reduce((total, group) => total + group.notes.length, 0);
  return { title, count: notes ? notesLabel(notes) : "" };
}

/**
 * The rows a list puts on screen in order: a heading per folder, and its notes under it unless the
 * folder is folded away. A folder's own label is what folds it.
 */
export function visibleRows(groups, collapsed = []) {
  const rows = [];
  for (const group of groups) {
    const folded = collapsed.includes(group.label);
    rows.push({ kind: "group", label: group.label, group, folded });
    if (!folded)
      for (const note of group.notes) rows.push({ kind: "note", label: group.label, note });
  }
  return rows;
}

/** The notes a list shows as rows, in the order the keyboard walks them. */
export const noteIds = (groups, collapsed = []) =>
  visibleRows(groups, collapsed).flatMap((row) => (row.kind === "note" ? [row.note.id] : []));

/**
 * The note the keyboard moves to: `by` rows on from `cursor`, kept at the ends. A cursor that is no
 * longer among the notes — another list, a folded folder — starts again at the end it came from.
 */
export function moveCursor(ids, cursor, by) {
  if (!ids.length) return undefined;
  const at = ids.indexOf(cursor);
  if (at < 0) return by > 0 ? ids[0] : ids[ids.length - 1];
  return ids[Math.min(ids.length - 1, Math.max(0, at + by))];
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
  const found =
    panel.hits && panel.hits.key === shown.key && panel.hits.rev === shown.rev ? panel.hits : null;
  if (!found) return { state: "looking", query };
  if (!found.hits.length) return { state: "none", query, held: found.held, scanned: found.scanned };
  return { state: "found", query, found };
}
