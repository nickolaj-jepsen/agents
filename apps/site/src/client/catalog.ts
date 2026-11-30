/**
 * The developer pages. The harness and size switches are radio buttons that CSS reads
 * (Toolbar.astro), so what is left to script is what goes with a choice: it is written into the
 * URL's query (`h`, `size`), so a link shows what it says; `f` switches between the harnesses; the
 * story being read keeps its place while what is drawn above it changes; and the sidebar marks the
 * story in view.
 */
import { spy } from "./spy.ts";

const radios = (name: string) => [
  ...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`),
];
const harness = radios("kit-h");
const sizes = radios("kit-size");
const chosen = (group: HTMLInputElement[]) => group.find((r) => r.checked)?.value;

function syncUrl(): void {
  const u = new URL(location.href);
  const set = (k: string, v: string | undefined) =>
    v ? u.searchParams.set(k, v) : u.searchParams.delete(k);
  const h = chosen(harness);
  set("h", h === "both" ? undefined : h);
  set("size", chosen(sizes));
  history.replaceState(null, "", u);
}

// A switch changes what is drawn above the story being read, so the page would jump. What is at the
// reading line (a third of the way down under the bar) keeps its place: the render there, or, if it
// is switched away, the other harness's render of the same story, so switching harness flips one
// render for the other; else the story's heading, or the props'. `mark` is called before the change
// and gives back what puts the page right after it.
const stages = [...document.querySelectorAll<HTMLElement>(".story-stage")];
const visible = (el: Element) => el.getClientRects().length > 0;
function mark(): () => void {
  const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const line = top + (innerHeight - top) / 3;
  const atLine = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.top <= line && r.bottom > line;
  };
  const props = document.getElementById("props");
  const blocks = [...stages, ...(props ? [props] : [])];
  const here = blocks.find(atLine) ?? blocks.find((el) => el.getBoundingClientRect().bottom > top);
  if (!here) return () => {};
  const head = here.querySelector<HTMLElement>(".rhead, .section-head") ?? here;
  const cells = [...here.querySelectorAll<HTMLElement>(".cell")];
  const anchor = cells.find((c) => visible(c) && atLine(c)) ?? head;
  const before = anchor.getBoundingClientRect().top;
  return () => {
    const after = visible(anchor) ? anchor : (cells.find(visible) ?? head);
    const dy = after.getBoundingClientRect().top - before;
    if (Math.abs(dy) >= 1) scrollTo({ top: scrollY + dy, behavior: "instant" });
  };
}

const toolbar = document.querySelector<HTMLElement>(".toolbar");
if (toolbar) {
  // A radio is already changed by the time it says so; the press or the key before it is when the
  // page still stands as it was.
  let settle: (() => void) | null = null;
  toolbar.addEventListener("pointerdown", () => (settle = mark()), true);
  toolbar.addEventListener("keydown", () => (settle = mark()), true);
  toolbar.addEventListener("change", () => {
    settle?.();
    settle = null;
    syncUrl();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "f" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (
      (e.target as HTMLElement).matches(
        "input:not([type=radio]), textarea, select, [contenteditable]",
      )
    )
      return;
    // Claude Code, then pi, then back; from both, Claude Code.
    const next = harness.find((r) => r.value === (chosen(harness) === "claude" ? "pi" : "claude"));
    if (!next) return;
    settle = mark();
    next.checked = true;
    // Setting it fires nothing; the bar above, and site.ts, which remembers the choice, hear this.
    next.dispatchEvent(new Event("change", { bubbles: true }));
  });

  syncUrl();
}

// The current component's stories (and its props) are its sidebar links.
spy(".cat-list > li.here .stories a", { end: true });
