// The notes of a store as a tree: each group's notes placed under the folders their paths name,
// what every folder holds counted, folders before files, and the rows a tree puts on screen — the
// whole tree, a search's matches with the folders above them, and where the keyboard goes.
// Pure: `main.js` draws these rows, `controller.js` walks them.

/**
 * A group's root. A store folder and the harness's memory are told apart by their id, not by their
 * name: a store folder called `memory` is `store:memory`, and the memory itself is `memory`.
 */
const rootOf = (group) => (group.isMemory ? "memory" : `store:${group.label}`);

/** The label of the notes that are in no folder (`LOOSE` of the shelf). */
const LOOSE = "store";
/** A loose note's path has no folder; a fixture without a path is one. */
const isLoose = (note) => !(note.path ?? "").includes("/");
/**
 * The root a note is under. Loose notes and a folder that is called `store` share a group; the
 * folder's own root is `folder:store`, so the two are two roots and never one list.
 */
const rootIdOf = (group, note) =>
  group.label === LOOSE && !group.isMemory && !isLoose(note) ? "folder:store" : rootOf(group);

/** The three parts of Files, in the order they are drawn, with the heading each has. */
export const SECTIONS = [
  { id: "folders", label: "Folders" },
  { id: "loose", label: "Loose files" },
  { id: "memory", label: "Kept by Claude Code" },
];
const sectionOf = (node) => (node.memory ? "memory" : node.loose ? "loose" : "folders");

/** Folders before files, each by name: the order a tree is read in, whatever the shelf's ages. */
const byName = (a, b) =>
  a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1;

/** Fills in every folder's count: the notes under it, its folders included. */
function counted(node) {
  if (node.kind === "file") return 1;
  node.children.sort(byName);
  node.notes = node.children.reduce((total, child) => total + counted(child), 0);
  node.at = node.children.reduce((at, child) => Math.max(at, child.note?.at ?? child.at ?? 0), 0);
  return node.notes;
}

/** One group as a tree: its notes under the folders their names give. */
function treeOf(group, notes = group.notes, id = rootOf(group), loose = false) {
  const root = {
    id,
    name: group.label,
    kind: "dir",
    depth: 0,
    memory: group.isMemory === true,
    loose,
    artefacts: group.artefacts,
    children: [],
    notes: 0,
  };
  for (const note of notes) {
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
  return leveled(joined(root), 0);
}

/**
 * A top folder that only leads to one folder is one row with them (a chain of them too): "workflows/age-native-secrets". The
 * row keeps the innermost folder's id, which the ids of its files are built from. Loose files and
 * the memory are left as they are.
 */
function joined(node) {
  if (node.kind !== "dir") return node;
  let inner = node;
  let name = node.name;
  while (
    !node.loose &&
    !node.memory &&
    inner.children.length === 1 &&
    inner.children[0].kind === "dir"
  ) {
    inner = inner.children[0];
    name += `/${inner.name}`;
  }
  const { memory, loose, artefacts } = node;
  const out = inner === node ? node : { ...inner, name, memory, loose, artefacts };
  out.children = inner.children;
  return out;
}

/** Every node under `node` set to its place: `depth` for it, one more for each level down. */
function leveled(node, depth) {
  node.depth = depth;
  if (node.kind === "dir") for (const child of node.children) leveled(child, depth + 1);
  return node;
}

/** Every group as a tree, in the order the shelf lists them: the memory last, read-only. */
export function forestOf(groups) {
  const roots = groups.flatMap((group) => {
    if (group.label !== LOOSE || group.isMemory) return [treeOf(group)];
    const loose = group.notes.filter(isLoose);
    const folder = group.notes.filter((note) => !isLoose(note));
    return [
      ...(loose.length || !folder.length ? [treeOf(group, loose, rootOf(group), true)] : []),
      ...(folder.length ? [treeOf(group, folder, "folder:store")] : []),
    ];
  });
  const rank = (root) => SECTIONS.findIndex((section) => section.id === sectionOf(root));
  return roots.sort((a, b) => rank(a) - rank(b));
}

/** The id of the row a note is drawn as, under its group's root. */
export const rowIdOf = (groups, note) => {
  const group = groups.find((candidate) => candidate.notes.includes(note));
  return group ? `${rootIdOf(group, note)}/${note.name}` : note.name;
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
 * @returns {{ id: string, node: any, parent: string | null, depth: number, open: boolean, section: string }[]}
 */
export function rowsOf(forest, { state = { opened: [] }, keep, flat = false } = {}) {
  const rows = [];
  let section = "folders";
  const walk = (node, parent) => {
    if (keep && !keep(node)) return;
    // Loose files are no folder: in `flat` rows they stand alone, at the left, with no row above them.
    if (flat && node.loose) {
      for (const child of node.children) {
        if (keep && !keep(child)) continue;
        rows.push({ id: child.id, node: child, parent: null, depth: 0, open: false, section });
      }
      return;
    }
    const open = node.kind === "dir" && (keep ? true : isOpen(state, node));
    rows.push({ id: node.id, node, parent, depth: node.depth, open, section });
    if (open) for (const child of node.children) walk(child, node.id);
  };
  for (const root of forest) {
    section = sectionOf(root);
    walk(root, null);
  }
  return rows;
}

/** The row the keyboard moves `by` rows to, kept at either end; a row it is not on starts at one. */
export function stepRow(rows, cursor, by) {
  if (!rows.length) return null;
  const at = rows.findIndex((row) => row.id === cursor);
  if (at < 0) return (by > 0 ? rows[0] : rows[rows.length - 1]).id;
  return rows[Math.min(rows.length - 1, Math.max(0, at + by))].id;
}

/** The title to show after a file's name: none when it only says the name again. */
export function titleAfter(name, title) {
  const plain = (text) => text.toLowerCase().replace(/\.(md|html?)$/, "");
  if (!title || plain(title) === plain(name.split("/").pop() ?? name)) return null;
  return title;
}
