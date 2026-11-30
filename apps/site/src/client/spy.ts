/**
 * Marks, among links to places on the page, the one whose place is being read: the last whose
 * target is above a line a third of the way down the screen under the masthead, so the mark follows
 * what fills the screen, not what has just left it.
 */
export function spy(selector: string, { end = false }: { end?: boolean } = {}): void {
  const links = new Map(
    [...document.querySelectorAll<HTMLAnchorElement>(selector)].map(
      (a) => [a.hash.slice(1), a] as const,
    ),
  );
  const targets = [...links.keys()]
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => el !== null);
  if (!targets.length) return;
  let queued = false;
  const update = (): void => {
    queued = false;
    const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
    const line = top + (innerHeight - top) / 3;
    let here: string | null = null;
    for (const t of targets)
      if (t.offsetParent !== null && t.getBoundingClientRect().top <= line) here = t.id;
    // With `end`, the last target is the one at the page's end, however short it is.
    if (end && innerHeight + scrollY >= document.documentElement.scrollHeight - 2)
      here = targets[targets.length - 1]!.id;
    for (const [id, a] of links)
      if (id === here) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    // Keep the marked entry inside the rail's own scroll.
    const cur = links.get(here ?? "");
    const rail = cur?.closest<HTMLElement>(".rail");
    if (cur && rail && rail.scrollHeight > rail.clientHeight) {
      const r = cur.getBoundingClientRect();
      const n = rail.getBoundingClientRect();
      if (r.top < n.top || r.bottom > n.bottom) rail.scrollTop += r.top - n.top - n.height / 3;
    }
  };
  const queue = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  update();
}
