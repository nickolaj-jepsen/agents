/**
 * The home page's switch: Both, or one harness, narrowing the plugins to those that run in it and
 * to that harness's picture and install command. And its filter, which narrows the skills and
 * bundles to the rows whose name or line has what is typed.
 */
import { readHarness, writeHarness } from "./prefs.ts";

const list = document.querySelector<HTMLElement>("[data-plugins]");
const switches = [...document.querySelectorAll<HTMLButtonElement>("[data-set-h]")];

if (list && switches.length) {
  for (const b of switches) b.closest<HTMLElement>("[data-js]")!.hidden = false;
  list.classList.add("js");
  // The tiles, and the rows of the plugins that have no picture.
  const plugins = [...list.querySelectorAll<HTMLElement>("[data-harnesses]")];
  const count = document.querySelector("[data-count]");

  const apply = (h: "claude" | "pi" | null): void => {
    for (const b of switches)
      b.setAttribute(
        "aria-pressed",
        String((b.dataset.setH === "both" ? null : b.dataset.setH) === h),
      );
    if (h) list.dataset.h = h;
    else delete list.dataset.h;
    let shown = 0;
    for (const t of plugins) {
      const has = !h || t.dataset.harnesses!.split(" ").includes(h);
      t.hidden = !has;
      if (has) shown++;
      // The picture of the chosen harness; else the first, which is the plugin's own.
      const pics = [...t.querySelectorAll<HTMLElement>(".tile-pic .crop")];
      const mine = pics.find((p) => p.dataset.h === h) ?? pics[0];
      for (const p of pics) p.hidden = p !== mine;
    }
    if (count) count.textContent = String(shown);
  };

  for (const b of switches)
    b.addEventListener("click", () => {
      const h = b.dataset.setH === "both" ? null : (b.dataset.setH as "claude" | "pi");
      writeHarness(h);
      apply(h);
    });
  apply(readHarness());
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
