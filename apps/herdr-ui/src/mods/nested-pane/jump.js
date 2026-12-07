// `scroll` is null on the alternate screen (less, vi) or with no view, and `from_bottom` is 0 at
// the end: the jump to the end is offered only while the view sits in history.
export function showJump(pane) {
  return Boolean(pane?.scroll && pane.scroll.from_bottom > 0);
}
