import { expect, test, vi } from "vitest";
import * as recent from "../mods/notes/lists/recent.js";
import * as plans from "../mods/notes/lists/plans.js";
import * as reports from "../mods/notes/lists/reports.js";
import * as ideas from "../mods/notes/lists/ideas.js";
import * as fixes from "../mods/notes/lists/fixes.js";
import * as files from "../mods/notes/lists/files.js";

// What each list says for a store that has none to list: the link's own words, not "No plans yet".
vi.mock("gpui-kit", () => {
  const el: object = new Proxy(() => el, { get: () => () => el });
  return { div: () => el, svg: () => el };
});
vi.mock("herdr", () => ({ settings: () => ({ zoom: 1 }) }));
vi.mock("gpui-base", () => ({
  h_flex: () => ({}),
  v_flex: () => {
    const el: object = new Proxy(() => el, { get: () => () => el });
    return el;
  },
  v_virtual_list: () => ({}),
  Scrollbar: {},
}));

/** A view that writes down what was said, and fails on any draw of a list's own rows. */
const said = () => {
  const words: string[] = [];
  const view = {
    rowAt: new Map(),
    scroll: {},
    hint: (_t: unknown, text: string) => (words.push(text), {}),
    notice: (_t: unknown, text: string) => (words.push(text), {}),
    storeError: () => null,
    ctl: () => {
      throw new Error("a list drew its rows");
    },
    panel: {},
  };
  return { words, view };
};
const snapshot = (place: "none", notice: string) => ({
  place,
  notice,
  cwd: "/repo",
  groups: [],
  key: "k",
});

const LISTS = { recent, plans, reports, ideas, fixes, files };
for (const [name, list] of Object.entries(LISTS)) {
  test(`${name} says why a store that failed to set up, is a file or is held has no notes`, () => {
    for (const notice of [
      "Couldn't set up the store: cannot create it",
      "Another session is setting up this repository's store.",
      ".agents/store is a file",
    ]) {
      const { words, view } = said();
      (list.draw as (...a: unknown[]) => unknown)(view, {}, { shown: snapshot("none", notice) });
      expect(words).toEqual([notice]);
    }
  });
}

test("a tab key does nothing while a search's results are drawn, and leaves the list as it was", async () => {
  const { takeTab } = await import("../mods/notes/keys.js");
  const view = { panel: { query: "needle", tab: "plans" } };
  expect(takeTab(view as never, { key: "3", modifiers: {} })).toBe(false);
  expect(takeTab(view as never, { key: "]", modifiers: {} })).toBe(false);
  expect(view.panel.tab).toBe("plans");
  view.panel.query = "  ";
  expect(takeTab(view as never, { key: "3", modifiers: {} })).toBe(true);
  expect(view.panel.tab).toBe("reports");
});

test("c toggles the contents panel of the mode the reader is drawn in, not the stored one", async () => {
  const { takeReader } = await import("../mods/notes/keys.js");
  const { contents, floating, place } = await import("../mods/notes/reader-state.js");
  place.mode = "docked"; // asked for, but the dock could not open
  floating.drawn = "floating";
  floating.reader = { version: 0 } as never;
  const before = { ...contents };
  expect(takeReader({} as never, { key: "c", modifiers: {} })).toBe(true);
  expect(contents).toEqual({ floating: !before.floating, docked: before.docked });
  floating.reader = null;
});
