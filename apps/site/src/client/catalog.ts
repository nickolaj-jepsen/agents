/**
 * The developer pages. CSS reads the harness and the size (Toolbar.astro), so what is left to script is what goes with a
 * choice: the address says it, so that a link shows the same; `f` changes the harness; and what is being read keeps its
 * place while what is drawn above it changes. A picture that scrolls in its frame can be reached with the keyboard.
 */
const harness = [...document.querySelectorAll<HTMLInputElement>('input[name="kit-h"]')];
const chosen = () => harness.find((r) => r.checked)?.value;
const size = document.querySelector<HTMLSelectElement>('select[name="kit-size"]');

function syncUrl(): void {
  const url = new URL(location.href);
  const set = (key: string, value?: string) =>
    value ? url.searchParams.set(key, value) : url.searchParams.delete(key);
  const h = chosen();
  set("h", h === "both" ? undefined : h);
  set("size", size?.value);
  history.replaceState(null, "", url);
}

// What is at the reading line, a third of the way down under the bar, stays there: the picture, or, when its harness is
// switched away, the other one's of the same story, so that the switch flips one for the other. Or else the heading.
// `mark` is called before the change, and gives back what puts the page right after it.
const parts = [...document.querySelectorAll<HTMLElement>("#stories > section, #stories ~ section")];
const visible = (el: Element) => el.getClientRects().length > 0;
function mark(): () => void {
  const start = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const line = start + (innerHeight - start) / 3;
  const atLine = (el: Element) => {
    const { top, bottom } = el.getBoundingClientRect();
    return top <= line && bottom > line;
  };
  const here = parts.find(atLine) ?? parts.find((el) => el.getBoundingClientRect().bottom > start);
  if (!here) return () => {};
  const head = here.querySelector("h2") ?? here;
  const renders = [...here.querySelectorAll(".render")];
  const anchor = renders.find((r) => visible(r) && atLine(r)) ?? head;
  const before = anchor.getBoundingClientRect().top;
  return () => {
    const after = visible(anchor) ? anchor : (renders.find(visible) ?? head);
    const moved = after.getBoundingClientRect().top - before;
    if (Math.abs(moved) >= 1) scrollTo({ top: scrollY + moved, behavior: "instant" });
  };
}

const bar = document.querySelector<HTMLElement>(".bar");
if (bar) {
  // A control has changed by the time it says so. The press or the key before it is when the page still stands as it was.
  let settle: (() => void) | undefined;
  bar.addEventListener("pointerdown", () => (settle = mark()), true);
  bar.addEventListener("keydown", () => (settle = mark()), true);
  bar.addEventListener("change", () => {
    settle?.();
    settle = undefined;
    syncUrl();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "f" || e.ctrlKey || e.metaKey || e.altKey) return;
    const at = e.target as HTMLElement;
    if (at.matches("input:not([type=radio]), textarea, select, [contenteditable]")) return;
    // Claude Code, then pi, then back; from both, Claude Code.
    const next = harness.find((r) => r.value === (chosen() === "claude" ? "pi" : "claude"));
    if (!next) return;
    settle = mark();
    next.checked = true;
    // Setting it fires nothing; the bar, and remember.ts, which keeps the choice, hear this.
    next.dispatchEvent(new Event("change", { bubbles: true }));
  });

  syncUrl();
}

// Only a picture that scrolls is a stop for the Tab key, and a stop has a name.
const fits = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    const view = target as HTMLElement;
    if (view.scrollWidth > view.clientWidth) {
      view.tabIndex = 0;
      view.role = "group";
      view.ariaLabel = view.querySelector("img")?.alt ?? null;
    } else for (const name of ["tabindex", "role", "aria-label"]) view.removeAttribute(name);
  }
});
for (const view of document.querySelectorAll(".view")) fits.observe(view);
