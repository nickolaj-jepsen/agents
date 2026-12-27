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

// What is being read stays where it is: the last heading, drawing or feature to start above the reading line, a third of
// the way down under the bar. When a drawing is switched away, the other harness's of its story takes its place, so that
// the switch flips one for the other. Where there is none, the story's heading is what stays.
const parts = [...document.querySelectorAll(".fp-section-head, .render, .features tr")];
const visible = (el: Element) => el.getClientRects().length > 0;
const topOf = (el: Element) => el.getBoundingClientRect().top;
let held: { part: Element; at: number } | undefined;
/** Called before the change, it gives back what puts the page right after it. */
function mark(): () => void {
  // Without a scroll since the last change it is still the same part, so that switching back undoes the switch.
  if (!held || Math.abs(scrollY - held.at) > 1) {
    const start = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const line = start + (innerHeight - start) / 3;
    const above = parts.filter((el) => visible(el) && topOf(el) <= line);
    // Of those side by side, the first.
    const part = above.sort((a, b) => topOf(b) - topOf(a))[0];
    held = part && { part, at: scrollY };
  }
  if (!held) return () => {};
  const { part } = held;
  const story = part.closest("section")!;
  const shown = () => (visible(part) ? part : [...story.querySelectorAll(".render")].find(visible));
  const was = shown();
  const before = topOf(was ?? story);
  const head = topOf(story);
  return () => {
    const now = shown();
    const moved = was && now ? topOf(now) - before : topOf(story) - head;
    if (Math.abs(moved) >= 1) scrollTo({ top: scrollY + moved, behavior: "instant" });
    held = { part, at: scrollY };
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
