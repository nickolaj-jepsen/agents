// The notes of a store as a tree: each group's notes placed under the folders their paths name,
// what every folder holds counted, folders before files, and the rows a tree puts on screen — the
// whole tree, a search's matches with the folders above them, and where the keyboard goes.
// Pure: `main.js` draws these rows, `controller.js` walks them.

/**
 * A group's root. A store folder and the harness's memory are told apart by their id, not by their
 * name: a store folder called `memory` is `store:memory`, and the memory itself is `memory`.
 */
const rootOf = (group) => (group.isMemory ? "memory" : `store:${group.label}`);

/** Folders before files, each by name: the order a tree is read in, whatever the shelf's ages. */
const byName = (a, b) =>
  a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1;

/** Fills in every folder's count: the notes under it, its folders included. */
function counted(node) {
  if (node.kind === "file") return 1;
  node.children.sort(byName);
  node.notes = node.children.reduce((total, child) => total + counted(child), 0);
  return node.notes;
}

/** One group as a tree: its notes under the folders their names give. */
function treeOf(group) {
  const root = {
    id: rootOf(group),
    name: group.label,
    kind: "dir",
    depth: 0,
    memory: group.isMemory === true,
    artefacts: group.artefacts,
    children: [],
    notes: 0,
  };
  for (const note of group.notes) {
    const parts = note.name.split("/").filter(Boolean);
    const file = parts.pop() ?? note.name;
    let parent = root;
    for (const part of parts) {
      let next = parent.children.find((child) => child.kind === "dir" && child.name === part);
      if (!next) {
        next = {
          id: `${parent.id}/${part}`,
          name: part,
          kind: "dir",
          depth: parent.depth + 1,
          children: [],
          notes: 0,
        };
        parent.children.push(next);
      }
      parent = next;
    }
    parent.children.push({
      id: `${parent.id}/${file}`,
      name: file,
      kind: "file",
      depth: parent.depth + 1,
      note,
    });
  }
  counted(root);
  return root;
}

/** Every group as a tree, in the order the shelf lists them: the memory last, read-only. */
export const forestOf = (groups) => groups.map(treeOf);

/** The id of the row a note is drawn as, under its group's root. */
export const rowIdOf = (groups, note) => {
  const group = groups.find((candidate) => candidate.notes.includes(note));
  return group ? `${rootOf(group)}/${note.name}` : note.name;
};

/**
 * Whether a folder shows what is in it with nothing remembered about it. No folder does: the first
 * look at a repository is its roots and their counts — a hundred notes are four lines of topics —
 * and each topic is opened on purpose.
 */
export const openByDefault = () => false;

/** Whether a folder is open, from what the person opened by hand in this repository. */
export const isOpen = (state, node) => state.opened.includes(node.id);

/** What a click on `node` writes: it closes an open folder, and opens a closed one. */
export function toggleFold(state, node) {
  const without = (ids) => ids.filter((id) => id !== node.id);
  return {
    opened: isOpen(state, node) ? without(state.opened) : [...without(state.opened), node.id],
  };
}

/** Every folder in the tree, root to leaf: what opening them all means. */
export function folderIds(forest) {
  const ids = [];
  const walk = (node) => {
    if (node.kind !== "dir") return;
    ids.push(node.id);
    for (const child of node.children) walk(child);
  };
  for (const root of forest) walk(root);
  return ids;
}

/**
 * The rows a tree puts on screen, top to bottom, each with the folder that holds it: a folder, and
 * then — when it is open — what is in it, its folders before its files.
 * @param state The folders a person opened (`panel.opened`); every folder starts closed.
 * @param keep While searching, what leads to a match: the matches, and the folders above them.
 *   What is kept is drawn open, and keeping it writes nothing to `state`.
 */
export function rowsOf(forest, { state = { opened: [] }, keep } = {}) {
  const rows = [];
  const walk = (node, parent) => {
    if (keep && !keep(node)) return;
    const open = node.kind === "dir" && (keep ? true : isOpen(state, node));
    rows.push({ id: node.id, node, parent, depth: node.depth, open });
    if (open) for (const child of node.children) walk(child, node.id);
  };
  for (const root of forest) walk(root, null);
  return rows;
}

/**
 * What a search keeps as a tree: the files that matched by their id, and every folder above each of
 * them, root included. Nothing here is a fold: it is what the answer looks like, not what is saved.
 */
export function keptIds(groups, noteIds) {
  const keep = new Set();
  for (const group of groups) {
    const root = rootOf(group);
    for (const note of group.notes) {
      if (!noteIds.has(note.id)) continue;
      keep.add(root);
      const parts = note.name.split("/").filter(Boolean);
      parts.pop();
      let path = root;
      for (const part of parts) {
        path = `${path}/${part}`;
        keep.add(path);
      }
      keep.add(`${root}/${note.name}`);
    }
  }
  return keep;
}

/** The row the keyboard moves `by` rows to, kept at either end; a row it is not on starts at one. */
export function stepRow(rows, cursor, by) {
  if (!rows.length) return null;
  const at = rows.findIndex((row) => row.id === cursor);
  if (at < 0) return (by > 0 ? rows[0] : rows[rows.length - 1]).id;
  return rows[Math.min(rows.length - 1, Math.max(0, at + by))].id;
}
