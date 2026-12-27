/**
 * Keeps what is chosen in a control that has a Remember.astro after it, and sets the others on the page that ask the
 * same thing. The choice itself is HTML and CSS, so it works without this.
 */
import { choose, kept } from "../lib/remember.ts";

const MARK = "script[data-store]";

document.addEventListener("change", ({ target }) => {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
  const control = target.closest(`:has(+ ${MARK})`);
  const mark = control?.nextElementSibling;
  if (!(mark instanceof HTMLScriptElement)) return;
  const { store = "" } = mark.dataset;
  let { value, surface } = kept(target.value);
  try {
    localStorage.setItem(store, value);
    if (surface) localStorage.setItem("agents-s", surface);
    surface ??= localStorage.getItem("agents-s") ?? undefined;
  } catch {
    // It is chosen all the same, on this page.
  }
  for (const other of document.querySelectorAll<HTMLElement>(MARK))
    if (other !== mark && other.dataset.store === store && other.previousElementSibling)
      choose(other.previousElementSibling, value, surface);
});
