// The docked reader. Pure parts first: whether the dock fits beside a terminal that keeps its least
// width, which section is at the top, what the saved state restores, and what the layout file
// must hold (a closed dock takes no space; the other blocks stay as they were). Then, in a real
// Herdr: the reader opens floating the first time, Dock moves it beside the terminal, Float moves
// it back to the same note and place, a note pressed while docked replaces the docked one, text
// is selected and copied by mouse, the mode is stored, and a shrunk app window reopens a floating
// reader on screen. It needs `herdr-app` and Linux; with them, an instance that doesn't start fails.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import {
  DOCK,
  TERMINAL_MIN,
  dockPlan,
  terminalWidth,
  topSection,
} from "../mods/notes/dock.pure.js";
import { contents, place, restoreState, snapshotState } from "../mods/notes/reader-state.js";

const layout = JSON.parse(
  readFileSync(new URL("../layouts/nested.json", import.meta.url), "utf8"),
) as Node;
type Node = {
  id: string;
  size?: { px?: number };
  hidden?: boolean;
  children?: Node[];
  [k: string]: unknown;
};
const find = (node: Node, id: string): Node | null =>
  node.id === id ? node : ((node.children ?? []).map((c) => find(c, id)).find(Boolean) ?? null);

describe("whether the dock fits", () => {
  const wide = { width: 1800, height: 1000 };
  test("a wide window docks at the width asked for, leaving the terminal its least", () => {
    const plan = dockPlan(wide, { panel: 368, wanted: 520 });
    expect(plan).toEqual({ ok: true, width: 520 });
    expect(terminalWidth(wide, { panel: 368, dock: 520 })).toBeGreaterThanOrEqual(TERMINAL_MIN);
  });
  test("the dock is made narrower rather than squeeze the terminal, down to its own least", () => {
    const plan = dockPlan({ width: 1500, height: 900 }, { panel: 368, wanted: 700 });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.width).toBeLessThan(700);
      expect(plan.width).toBeGreaterThanOrEqual(DOCK.min);
      expect(terminalWidth({ width: 1500, height: 900 }, { panel: 368, dock: plan.width })).toBe(
        TERMINAL_MIN,
      );
    }
  });
  test("where both don't fit it says so in words and offers no width", () => {
    const plan = dockPlan({ width: 1000, height: 800 }, { panel: 368, wanted: 520 });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.text).toMatch(/room|wide|narrow/i);
  });
  test("a layout without the dock block says so", () => {
    const plan = dockPlan(wide, { panel: 0, wanted: 520, hasBlock: false });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.text).toMatch(/layout/i);
  });
  test("the panel being closed leaves more room", () => {
    expect(dockPlan({ width: 1100, height: 800 }, { panel: 0, wanted: 520 }).ok).toBe(true);
  });
});

describe("the place in a note", () => {
  const sections = [0, 100, 400, 900].map((offset) => ({ id: null, offset, text: "" }));
  test("is the section at the top of what is scrolled", () => {
    expect(topSection(sections, 0, 1000, 1000)).toBe(0);
    expect(topSection(sections, 500, 1000, 1000)).toBe(2);
    expect(topSection(sections, 950, 1000, 1000)).toBe(3);
  });
  test("is the first section for an empty or unmeasured body", () => {
    expect(topSection(sections, 0, 0, 0)).toBe(0);
    expect(topSection([], 10, 100, 100)).toBe(0);
  });
});

describe("the state that lasts", () => {
  test("the mode and each mode's contents state are restored, and bad values are ignored", () => {
    restoreState({ mode: "docked", contents: { floating: false, docked: true }, width: 600 });
    expect(place.mode).toBe("docked");
    expect(contents).toEqual({ floating: false, docked: true });
    expect(snapshotState()).toEqual({
      mode: "docked",
      contents: { floating: false, docked: true },
      width: 600,
    });
    restoreState({ mode: "sideways", contents: 3, width: "wide" });
    expect(place.mode).toBe("docked");
    expect(contents).toEqual({ floating: false, docked: true });
    expect(snapshotState().width).toBe(600);
    restoreState(undefined);
    restoreState({ mode: "floating", contents: { floating: true, docked: false } });
    expect(place.mode).toBe("floating");
  });
});

describe("the layout file", () => {
  test("the dock is a hidden block between the terminal and the panel, taking no space closed", () => {
    const dock = find(layout, "notes-dock");
    expect(dock?.hidden).toBe(true);
    expect(dock?.content).toEqual({ mod: "notes", props: { dock: true } });
    const row = find(layout, "work-body")!;
    expect((row.children ?? []).map((c) => c.id)).toEqual(["main", "notes-dock", "panel"]);
  });
  test("the other blocks are where they were", () => {
    expect(find(layout, "panel")?.size).toEqual({ px: 368 });
    expect(find(layout, "panel")?.hidden).toBe(true);
    expect(find(layout, "sidebar")?.size).toEqual({ px: 268 });
    expect((find(layout, "root")?.children ?? []).map((c) => c.id)).toEqual([
      "header-inset",
      "tabs",
      "workspace",
      "workqueue-feed",
      "notes-feed",
    ]);
  });
});
