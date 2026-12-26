/** Minimal shape of a node in a Herdr layout tree. */
export interface LayoutNode {
  id?: string;
  active?: string;
  size?: { px?: number; fr?: number };
  hidden?: boolean;
  children?: LayoutNode[];
  [key: string]: unknown;
}

/** Finds the first layout node with `id` in a Herdr layout tree. */
export function findNode(node: unknown, id: string): LayoutNode | null {
  if (!node || typeof node !== "object") return null;
  const candidate = node as LayoutNode;
  if (candidate.id === id) return candidate;
  for (const child of candidate.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}
