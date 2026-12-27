/**
 * What a visitor chooses is kept for the next page. Every switch that asks the same thing has the same `store`, and what
 * is kept is the same word for all of them: for a harness its name in lib/harness.ts, or `both`.
 */

/** Where a choice is kept: the harness, where Claude Code runs, and the size of a terminal on the developer pages. */
export type Store = "agents-h" | "agents-s" | "kit-size";

/**
 * Sets a control to `value` when it has that choice, and says whether it did. The control is anything with radios or a
 * `<select>` in it. The sets of a gallery have the words that show as their values, and Claude Code can have 2 of them,
 * so there the `surface` counts too.
 *
 * It also runs as text in the page (`restoring`), so it uses nothing from outside itself.
 */
export function choose(control: Element, value: string | null, surface?: string | null): boolean {
  const claude = surface === "vscode" ? ["VS Code", "Claude Code"] : ["Claude Code", "VS Code"];
  for (const name of value === "claude" ? [value, ...claude] : [value])
    for (const field of control.querySelectorAll<HTMLInputElement | HTMLOptionElement>(
      "input, option",
    )) {
      if (field.value !== name) continue;
      if ("checked" in field) field.checked = true;
      else field.selected = true;
      return true;
    }
  return false;
}

/** What is kept for the value of a control: the word itself, and for a set of a gallery also the surface it shows. */
export function kept(value: string): { value: string; surface?: string } {
  if (value === "Claude Code") return { value: "claude", surface: "terminal" };
  if (value === "VS Code") return { value: "claude", surface: "vscode" };
  return { value };
}

/** Puts a choice back in the control right before the script: the one in the address, or else the one that is kept. */
function restore(set: typeof choose): void {
  const script = document.currentScript as HTMLScriptElement;
  const control = script.previousElementSibling;
  const { store = "", query } = script.dataset;
  if (!control || (query && set(control, new URLSearchParams(location.search).get(query)))) return;
  try {
    const surface = localStorage.getItem("agents-s");
    if (set(control, localStorage.getItem(store), surface)) return;
    // No harness is chosen, and still a gallery that opens on Claude Code opens on the pictures of it that were.
    if (control.querySelector('input[value="Claude Code"]:checked'))
      set(control, "claude", surface);
  } catch {
    // A browser that keeps nothing for this site.
  }
}

/** The script that Remember.astro writes after a control, so that nothing is drawn on another choice first. */
export const restoring = (): string => `(${restore})(${choose})`;
