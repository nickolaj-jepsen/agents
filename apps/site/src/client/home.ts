/**
 * The home page's filter, which narrows the skills and bundles to the rows whose name or line has
 * what is typed, and a link to a folded group, which opens it. The harness switch and the number
 * beside "Plugins" are CSS (index.astro).
 */
import { say } from "./say.ts";

const input = document.querySelector<HTMLInputElement>("[data-filter]");
const skills = document.getElementById("skills");
if (input && skills) {
  const groups = [...skills.querySelectorAll<HTMLElement>(".group")].map((group) => ({
    group,
    rows: [...group.querySelectorAll<HTMLElement>(".srows > li")].map((row) => ({
      row,
      // The name and the line, not the install panel's commands, which every row has.
      text: `${row.querySelector(".name")?.textContent} ${row.querySelector(".what")?.textContent}`.toLowerCase(),
    })),
  }));
  const count = skills.querySelector<HTMLElement>("[data-skill-count]");
  const total = count?.textContent ?? "";
  const none = skills.querySelector<HTMLElement>("[data-none]");
  // A folded group opens while it holds a match, and goes back to how it stood after.
  const stood = new Map<HTMLDetailsElement, boolean>();

  let pause: ReturnType<typeof setTimeout> | undefined;
  const apply = (): void => {
    const q = input.value.trim().toLowerCase();
    let shown = 0;
    let bundles = 0;
    for (const { group, rows } of groups) {
      let hits = 0;
      for (const { row, text } of rows) {
        const hit = q === "" || text.includes(q);
        row.hidden = !hit;
        if (hit) hits++;
      }
      group.hidden = hits === 0;
      if (group.id === "bundles") bundles += hits;
      else shown += hits;
      if (!(group instanceof HTMLDetailsElement)) continue;
      if (q !== "") {
        if (!stood.has(group)) stood.set(group, group.open);
        group.open = hits > 0;
      } else if (stood.has(group)) {
        group.open = stood.get(group)!;
        stood.delete(group);
      }
    }
    if (count) count.textContent = q === "" ? total : `${shown} of ${total}`;
    if (none) none.hidden = shown + bundles > 0;
    // Said once the typing pauses, not at every key.
    clearTimeout(pause);
    if (q !== "")
      pause = setTimeout(
        () =>
          say(
            shown + bundles ? `Skills: ${shown}, bundles: ${bundles}` : (none?.textContent ?? ""),
          ),
        500,
      );
  };
  input.addEventListener("input", apply);
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || input.value === "") return;
    input.value = "";
    apply();
  });
  // `/` goes to the filter from anywhere a key is not already text.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const at = e.target as HTMLElement;
    if (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) return;
    e.preventDefault();
    input.focus();
    input.select();
  });
  apply();
}

// A link to a folded group opens it, for the browsers that do not open it themselves (Chrome and
// Firefox do): there is nowhere to scroll to in a closed one.
const unfold = (): void => {
  const target = location.hash
    ? document.getElementById(decodeURIComponent(location.hash.slice(1)))
    : null;
  const fold = target?.closest<HTMLDetailsElement>("details.fold");
  if (!target || !fold || fold.open) return;
  fold.open = true;
  target.scrollIntoView();
};
addEventListener("hashchange", unfold);
unfold();
