/**
 * The home page. Its harness switch is CSS (index.astro reads the chosen radio); what is left to
 * script is the number beside "Plugins", which says how many the switch leaves. And the filter,
 * which narrows the skills and bundles to the rows whose name or line has what is typed.
 */

const plugins = document.getElementById("plugins");
const count = plugins?.querySelector<HTMLElement>("[data-count]");
if (plugins && count) {
  const all = [...plugins.querySelectorAll<HTMLElement>("[data-harnesses]")];
  const tally = (): void => {
    const h = plugins.querySelector<HTMLInputElement>('input[name="harness"]:checked')?.value;
    const shown = all.filter(
      (p) => !h || h === "both" || p.dataset.harnesses!.split(" ").includes(h),
    );
    count.textContent = String(shown.length);
  };
  // site.ts restores the remembered harness and says so with a `change`, whichever runs first.
  plugins.addEventListener("change", tally);
  tally();
}

const input = document.querySelector<HTMLInputElement>("[data-filter]");
const skills = document.getElementById("skills");
if (input && skills) {
  input.closest<HTMLElement>("[data-js]")!.hidden = false;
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

  const apply = (): void => {
    const q = input.value.trim().toLowerCase();
    let shown = 0;
    let any = false;
    for (const { group, rows } of groups) {
      let hits = 0;
      for (const { row, text } of rows) {
        const hit = q === "" || text.includes(q);
        row.hidden = !hit;
        if (hit) hits++;
      }
      group.hidden = hits === 0;
      any ||= hits > 0;
      if (group.id !== "bundles") shown += hits;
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
    if (none) none.hidden = any;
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

// A link to a folded group opens it: the browser has nowhere to scroll to in a closed one.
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
