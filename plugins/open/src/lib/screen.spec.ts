import { describe, expect, it } from "vitest";
import { drawMenu, menuRows } from "./screen.ts";
import type { Menu, Row } from "./menus.ts";

const ROWS: Row[] = [
  { id: "a", label: "Open repository", action: { kind: "copy", text: "x", what: "path" } },
  { id: "b", label: "Create pull request", unavailable: "no remote" },
  {
    id: "c",
    label: "Open branch",
    description: "feat/a-branch-with-a-long-name-that-wraps-over-lines",
    action: { kind: "copy", text: "y", what: "path" },
  },
];
const MENU: Menu = { kind: "git", title: "Git", rows: ROWS };
const LOOK = { held: true, top: 0 };

describe("menuRows", () => {
  it("makes a row that can run a card, and a row that cannot run never one", () => {
    const rows = menuRows(ROWS, "a", undefined, true);
    expect(rows.map((r) => r.card === true)).toEqual([true, false, true]);
    expect(rows[1]?.disabled).toBe(true);
  });

  it("leaves the rows as they were without the option", () => {
    expect(menuRows(ROWS, "a").some((r) => "card" in r)).toBe(false);
  });
});

describe("drawMenu", () => {
  const lines = (isCards: boolean, focus: string) =>
    drawMenu(MENU, { ...LOOK, focus, isCards }, 60, 20).body;
  const inverse = (l: { spans: { inverse?: boolean }[] }) => l.spans.some((s) => s.inverse);
  const text = (l: { spans: { text: string }[] }) => l.spans.map((s) => s.text).join("");

  it("draws exactly the focused card as an inverse bar, with no pointer", () => {
    for (const focus of ["a", "c"]) {
      const body = lines(true, focus);
      expect(body.some((l) => text(l).includes("❯"))).toBe(false);
      const bar = body.filter(inverse);
      expect(bar.length).toBeGreaterThan(0);
      expect(new Set(bar.map((l) => l.hit))).toEqual(new Set([focus]));
      expect(body.filter((l) => l.hit === focus).every(inverse)).toBe(true);
    }
  });

  it("draws the pointer, no bar, without cards", () => {
    const body = lines(false, "a");
    expect(body.some((l) => text(l).includes("❯"))).toBe(true);
    expect(body.some(inverse)).toBe(false);
  });
});
