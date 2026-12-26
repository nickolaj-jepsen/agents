// The notes of a store as a tree: each group's notes placed under the folders their paths name,
// what every folder holds counted, folders before files, and the rows a tree puts on screen — the
// whole tree, and where the keyboard goes.
// Pure: `main.ts` draws these rows, `controller.ts` walks them.
import type { Note } from "@agents/notes/shelf.ts";

export interface TreeNote extends Note {
  path?: string;
}

export interface TreeGroup<N extends TreeNote = TreeNote> {
  label: string;
  notes: readonly N[];
  artefacts?: number;
  isMemory?: boolean;
  isArtifact?: boolean;
}

export type SectionId = "folders" | "loose" | "memory" | "artifacts";

export interface Section {
  readonly id: SectionId;
  readonly label: string;
}

export interface TreeDir<N extends TreeNote = TreeNote> {
  id: string;
  name: string;
  kind: "dir";
  depth: number;
  memory?: boolean;
  artifact?: boolean;
  loose?: boolean;
  artefacts?: number;
  children: TreeNode<N>[];
  notes: number;
  at: number;
}

export interface TreeFile<N extends TreeNote = TreeNote> {
  id: string;
  name: string;
  kind: "file";
  depth: number;
  note: N;
}

export type TreeNode<N extends TreeNote = TreeNote> = TreeDir<N> | TreeFile<N>;

export interface FoldState {
  opened: readonly string[];
}

export interface TreeRow<N extends TreeNote = TreeNote> {
  id: string;
  node: TreeNode<N>;
  parent: string | null;
  depth: number;
  open: boolean;
  section: SectionId;
}

/**
 * A group's root. A store folder and the harness's memory are told apart by their id, not by their
 * name: a store folder called `memory` is `store:memory`, and the memory itself is `memory`.
 */
const rootOf = (group: TreeGroup): string =>
  group.isMemory ? "memory" : group.isArtifact ? "artifacts" : `store:${group.label}`;

/** The label of the notes that are in no folder (`LOOSE` of the shelf). */
const LOOSE = "store";
/** A loose note's path has no folder; a fixture without a path is one. */
const isLoose = (note: TreeNote): boolean => !(note.path ?? "").includes("/");
/**
 * The root a note is under. Loose notes and a folder that is called `store` share a group; the
 * folder's own root is `folder:store`, so the two are two roots and never one list.
 */
const rootIdOf = (group: TreeGroup, note: TreeNote): string =>
  group.label === LOOSE && !group.isMemory && !group.isArtifact && !isLoose(note)
    ? "folder:store"
    : rootOf(group);

/** The four parts of Files, in the order they are drawn, with the heading each has. */
export const SECTIONS: readonly Section[] = [
  { id: "folders", label: "Folders" },
  { id: "loose", label: "Loose files" },
  { id: "memory", label: "Kept by Claude Code" },
  { id: "artifacts", label: "Antigravity artifacts" },
];

const sectionOf = <N extends TreeNote>(node: TreeDir<N>): SectionId =>
  node.memory ? "memory" : node.artifact ? "artifacts" : node.loose ? "loose" : "folders";

/** Folders before files, each by name: the order a tree is read in, whatever the shelf's ages. */
const byName = <N extends TreeNote>(a: TreeNode<N>, b: TreeNode<N>): number =>
  a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1;

/** Fills in every folder's count: the notes under it, its folders included. */
function counted<N extends TreeNote>(node: TreeNode<N>): number {
  if (node.kind === "file") return 1;
  node.children.sort(byName);
  node.notes = node.children.reduce((total, child) => total + counted(child), 0);
  node.at = node.children.reduce(
    (at, child) => Math.max(at, child.kind === "file" ? child.note.at : child.at),
    0,
  );
  return node.notes;
}

/** One group as a tree: its notes under the folders their names give. */
function treeOf<N extends TreeNote>(
  group: TreeGroup<N>,
  notes: readonly N[] = group.notes,
  id = rootOf(group),
  loose = false,
): TreeDir<N> {
  const root: TreeDir<N> = {
    id,
    name: group.label,
    kind: "dir",
    depth: 0,
    memory: group.isMemory === true,
    artifact: group.isArtifact === true,
    loose,
    artefacts: group.artefacts,
    children: [],
    notes: 0,
    at: 0,
  };
  for (const note of notes) {
    const parts = note.name.split("/").filter(Boolean);
    const file = parts.pop() ?? note.name;
    let parent = root;
    for (const part of parts) {
      let next = parent.children.find(
        (child): child is TreeDir<N> => child.kind === "dir" && child.name === part,
      );
      if (!next) {
        next = {
          id: `${parent.id}/${part}`,
          name: part,
          kind: "dir",
          depth: parent.depth + 1,
          children: [],
          notes: 0,
          at: 0,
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
function joined<N extends TreeNote>(node: TreeDir<N>): TreeDir<N> {
  let inner = node;
  let name = node.name;
  while (!node.loose && !node.memory && !node.artifact && inner.children.length === 1) {
    const only = inner.children[0];
    if (!only || only.kind !== "dir") break;
    inner = only;
    name += `/${inner.name}`;
  }
  const { memory, artifact, loose, artefacts } = node;
  const out: TreeDir<N> =
    inner === node ? node : { ...inner, name, memory, artifact, loose, artefacts };
  out.children = inner.children;
  return out;
}

/** Every node under `node` set to its place: `depth` for it, one more for each level down. */
function leveled<T extends TreeNode<N>, N extends TreeNote = TreeNote>(node: T, depth: number): T {
  node.depth = depth;
  if (node.kind === "dir") for (const child of node.children) leveled(child, depth + 1);
  return node;
}

/** Every group as a tree, in the order the shelf lists them: the memory last, read-only. */
export function forestOf<N extends TreeNote = TreeNote>(
  groups: readonly TreeGroup<N>[],
): TreeDir<N>[] {
  const roots = groups.flatMap((group) => {
    if (group.label !== LOOSE || group.isMemory || group.isArtifact) return [treeOf(group)];
    const loose = group.notes.filter(isLoose);
    const folder = group.notes.filter((note) => !isLoose(note));
    return [
      ...(loose.length || !folder.length ? [treeOf(group, loose, rootOf(group), true)] : []),
      ...(folder.length ? [treeOf(group, folder, "folder:store")] : []),
    ];
  });
  const rank = (root: TreeDir<N>): number =>
    SECTIONS.findIndex((section) => section.id === sectionOf(root));
  return roots.sort((a, b) => rank(a) - rank(b));
}

/** The id of the row a note is drawn as, under its group's root. */
export const rowIdOf = <N extends TreeNote = TreeNote>(
  groups: readonly TreeGroup<N>[],
  note: N,
): string => {
  const group = groups.find((candidate) => candidate.notes.includes(note));
  return group ? `${rootIdOf(group, note)}/${note.name}` : note.name;
};

/**
 * Whether a folder shows what is in it with nothing remembered about it. No folder does: the first
 * look at a repository is its roots and their counts — a hundred notes are four lines of topics —
 * and each topic is opened on purpose.
 */
export const openByDefault = (): boolean => false;

/** Whether a folder is open, from what the person opened by hand in this repository. */
export const isOpen = (state: FoldState, node: { id: string }): boolean =>
  state.opened.includes(node.id);

/** What a click on `node` writes: it closes an open folder, and opens a closed one. */
export function toggleFold(state: FoldState, node: { id: string }): { opened: string[] } {
  const without = (ids: readonly string[]): string[] => ids.filter((id) => id !== node.id);
  return {
    opened: isOpen(state, node) ? without(state.opened) : [...without(state.opened), node.id],
  };
}

/** Every folder in the tree, root to leaf: what opening them all means. */
export function folderIds<N extends TreeNote = TreeNote>(forest: readonly TreeDir<N>[]): string[] {
  const ids: string[] = [];
  const walk = (node: TreeNode<N>): void => {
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
 * @param forest
 * @param options `state`: the folders a person opened (`panel.opened`); every folder starts closed.
 */
export function rowsOf<N extends TreeNote = TreeNote>(
  forest: readonly TreeDir<N>[],
  { state = { opened: [] }, flat = false }: { state?: FoldState; flat?: boolean } = {},
): TreeRow<N>[] {
  const rows: TreeRow<N>[] = [];
  let section: SectionId = "folders";
  const walk = (node: TreeNode<N>, parent: string | null): void => {
    // Loose files are no folder: in `flat` rows they stand alone, at the left, with no row above them.
    if (flat && node.kind === "dir" && node.loose) {
      for (const child of node.children) {
        rows.push({ id: child.id, node: child, parent: null, depth: 0, open: false, section });
      }
      return;
    }
    const open = node.kind === "dir" && isOpen(state, node);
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
export function stepRow(
  rows: readonly { id: string }[],
  cursor: string | null | undefined,
  by: number,
): string | null {
  if (!rows.length) return null;
  const at = rows.findIndex((row) => row.id === cursor);
  if (at < 0) return (by > 0 ? rows[0] : rows[rows.length - 1])?.id ?? null;
  return rows[Math.min(rows.length - 1, Math.max(0, at + by))]?.id ?? null;
}

/** The title to show after a file's name: none when it only says the name again. */
export function titleAfter(name: string, title: string | null | undefined): string | null {
  const plain = (text: string): string => text.toLowerCase().replace(/\.(md|html?)$/, "");
  if (!title || plain(title) === plain(name.split("/").pop() ?? name)) return null;
  return title;
}
