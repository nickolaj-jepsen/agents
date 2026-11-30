/**
 * A skill page: the SKILL.md folds to its first screen (whole without script), the file list folds
 * away where it stands over the file instead of beside it, and the contents mark the heading in
 * view (toc.ts).
 */
import "./toc.ts";

const file = document.querySelector<HTMLElement>(".file.js");
const toggle = file?.querySelector<HTMLButtonElement>(".file-toggle");

function set(open: boolean): void {
  if (!file || !toggle) return;
  file.classList.toggle("collapsed", !open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.textContent = open ? "Show less" : `Read all of SKILL.md (${toggle.dataset.lines} lines)`;
}

const clip = file?.querySelector<HTMLElement>(".file-clip");
if (file && toggle && clip && clip.scrollHeight <= clip.clientHeight + 12 * 8) {
  file.classList.remove("collapsed");
  toggle.hidden = true;
} else if (file && toggle) {
  toggle.addEventListener("click", () => {
    const open = file.classList.contains("collapsed");
    set(open);
    // Closing: the frame's top goes back into view when it has scrolled above the screen.
    if (!open) {
      const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
      if (file.getBoundingClientRect().top < top) file.scrollIntoView({ block: "start" });
    }
  });

  const reveal = (id: string): void => {
    const t = id && document.getElementById(decodeURIComponent(id));
    if (t && file.contains(t)) set(true);
  };
  // A link to a heading opens the file first, so the browser finds the heading in place.
  document.addEventListener("click", (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (a) reveal(a.hash.slice(1));
  });
  addEventListener("hashchange", () => {
    reveal(location.hash.slice(1));
    document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  });
  if (location.hash) {
    reveal(location.hash.slice(1));
    document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }
}

// The file list is open beside the file. Over it, on a narrower screen, a long one starts folded,
// so the file is not a screen of names away.
const files = document.querySelector<HTMLDetailsElement>("details.files");
const beside = matchMedia("(min-width: 80rem)");
if (files) {
  const long = files.querySelectorAll("li").length > 6;
  const fit = (): void => {
    files.open = beside.matches || !long;
  };
  beside.addEventListener("change", fit);
  fit();
}
