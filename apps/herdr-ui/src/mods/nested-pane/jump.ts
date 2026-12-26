// `scroll` is null on the alternate screen (less, vi) or with no view, and `from_bottom` is 0 at
// the end: the jump to the end is offered only while the view sits in history.
export interface PaneScrollLike {
  from_bottom: number;
  total?: number;
  offset?: number;
  len?: number;
}

export function showJump(pane: { scroll?: PaneScrollLike | null } | null | undefined): boolean {
  return Boolean(pane?.scroll && pane.scroll.from_bottom > 0);
}
