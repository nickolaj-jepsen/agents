/**
 * A page's contents in the rail: the entry of the heading in view is marked, the last heading above
 * a line a third of the way down under the masthead.
 */

const links = new Map(
  [...document.querySelectorAll<HTMLAnchorElement>(".toc a")].map(
    (a) => [a.hash.slice(1), a] as const,
  ),
);
const targets = [...links.keys()]
  .map((id) => document.getElementById(id))
  .filter((el): el is HTMLElement => el !== null);
if (targets.length) {
  let queued = false;
  const update = (): void => {
    queued = false;
    const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
    const line = top + (innerHeight - top) / 3;
    let here: string | null = null;
    for (const t of targets)
      if (t.offsetParent !== null && t.getBoundingClientRect().top <= line) here = t.id;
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

export {};
