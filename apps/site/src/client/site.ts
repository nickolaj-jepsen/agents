/**
 * What every page does in the browser: copy buttons, a switch's choice kept for the next page, and
 * a demo video that plays while it is on screen. None of it moves anything on the page.
 */
import { say } from "./say.ts";

// A copy button carries what it copies (Command.astro, and a shell listing's head from markdown.ts).
document.addEventListener("click", (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>("button.copy[data-copy]");
  if (!button || button.dataset.done !== undefined) return;
  void navigator.clipboard.writeText(button.dataset.copy ?? "").then(
    () => {
      const label = button.textContent;
      button.textContent = "copied";
      button.dataset.done = "";
      say("Copied");
      setTimeout(() => {
        button.textContent = label;
        delete button.dataset.done;
      }, 1600);
    },
    () => {},
  );
});

// A switch is radio buttons that CSS reads (Pick.astro), so it works without this. What script adds
// is memory: the choice is kept under the switch's `store`, and Pick puts it back on the next page.
// A page's other switches of the same `store` ask the same thing, so they follow, where they have
// that choice.
document.addEventListener("change", (e) => {
  const radio = e.target;
  if (!(radio instanceof HTMLInputElement) || !radio.checked) return;
  const store = radio.closest<HTMLElement>("[data-store]")?.dataset.store;
  if (!store) return;
  const as = radio.dataset.as;
  if (as)
    for (const other of document.querySelectorAll<HTMLInputElement>(
      `[data-store="${store}"] input[data-as="${as}"]`,
    ))
      other.checked = true;
  try {
    if (as) localStorage.setItem(store, as);
    else localStorage.removeItem(store);
  } catch {}
});

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const videos = document.querySelectorAll<HTMLVideoElement>("video[data-autoplay]");
if (videos.length && "IntersectionObserver" in window) {
  // Pauses the observer made itself; any other pause or seek is the visitor's, and ends autoplay.
  const ours = new WeakSet<HTMLVideoElement>();
  const touched = new WeakSet<HTMLVideoElement>();
  const seen = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const v = e.target as HTMLVideoElement;
        const auto = !calm.matches && !touched.has(v);
        if (e.isIntersecting) {
          if (auto) void v.play().catch(() => {});
        } else if (!v.paused && (auto || v.offsetParent === null)) {
          // Scrolled away, a demo playing by itself stops; switched away in a gallery, any does.
          ours.add(v);
          v.pause();
        }
      }
    },
    { threshold: 0.5 },
  );
  for (const v of videos) {
    v.addEventListener("pause", () => {
      if (ours.has(v)) ours.delete(v);
      else touched.add(v);
    });
    v.addEventListener("seeking", () => touched.add(v));
    seen.observe(v);
  }
}
