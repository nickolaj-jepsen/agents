// The Notes tab's colours, tab bar widths and tab key bindings — pure checks.
// Live Herdr checks live in `src/e2e/notes-states.e2e.ts`.
import { describe, expect, test } from "vitest";
import {
  HOVER_CONTRAST,
  INKS,
  TEXT_CONTRAST,
  contrast,
  fills,
  over,
  parse,
  readable,
} from "../mods/notes/colors.pure.js";
import { tabKey } from "../mods/notes/keys.pure.js";
import { shownTabs } from "../mods/notes/tabs.js";
import { contentsHint, tabBar, tabWidth } from "../mods/notes/ui.js";

const IDS = ["recent", "plans", "reports", "ideas", "fixes", "files"];

// Herdr 0.1.21's `theme()` for graphite, its default, and for the owner's fireproof (read from the
// instance's own Herdr: the file's `colors` over what Herdr derives). Translucent fills are #rrggbbaa.
const GRAPHITE: Record<string, string> = {
  accent: "#96b2d7",
  background: "#17191d",
  blocked: "#f0705f",
  canvas: "#131518",
  dim: "#696a6d",
  foreground: "#eeeeef",
  hover: "#ffffff0e",
  muted: "#98999b",
  selected: "#ffffff17",
};
const FIREPROOF: Record<string, string> = {
  accent: "#CF6A4C",
  background: "#1c1b1a",
  blocked: "#DA702C",
  canvas: "#282726",
  dim: "#878580",
  foreground: "#eeeeef",
  hover: "#282726",
  muted: "#B7B5AC",
  selected: "#343331",
};
const PAPER: Record<string, string> = {
  accent: "#bc5215",
  background: "#fffcf0",
  blocked: "#bc5215",
  canvas: "#f2f0e5",
  dim: "#b7b5ac",
  foreground: "#100f0f",
  hover: "#e6e4d9",
  muted: "#6f6e69",
  selected: "#dad8ce",
};

describe("the colours a row's text sits on", () => {
  for (const [name, theme] of Object.entries({
    graphite: GRAPHITE,
    fireproof: FIREPROOF,
    paper: PAPER,
  })) {
    test(`${name}: every text colour reads at ${TEXT_CONTRAST}:1 on a plain, a hovered and a selected row`, () => {
      const t = readable(theme);
      for (const ink of INKS)
        for (const fill of fills(t))
          expect(contrast(parse(t[ink]!).slice(0, 3) as never, fill)).toBeGreaterThanOrEqual(
            TEXT_CONTRAST,
          );
    });
    test(`${name}: a row under the pointer is told apart from the canvas, and from a selected one`, () => {
      const t = readable(theme);
      const canvas = parse(t.canvas!).slice(0, 3) as [number, number, number];
      expect(contrast(over(t.hover!, t.canvas!), canvas)).toBeGreaterThanOrEqual(HOVER_CONTRAST);
      expect(contrast(over(t.selected!, t.canvas!), canvas)).toBeGreaterThanOrEqual(HOVER_CONTRAST);
      expect(over(t.hover!, t.canvas!).join()).not.toBe(over(t.selected!, t.canvas!).join());
    });
  }
  test("what the themes give is not enough: text under 4.5:1 on a row in graphite and in fireproof", () => {
    for (const theme of [GRAPHITE, FIREPROOF]) {
      const low = INKS.filter((ink) =>
        fills(theme).some(
          (fill) => contrast(parse(theme[ink]!).slice(0, 3) as never, fill) < TEXT_CONTRAST,
        ),
      );
      expect(low).toContain("dim");
    }
  });
  test("fireproof's own hover is its canvas, which is what readable() repairs", () => {
    expect(FIREPROOF.hover).toBe(FIREPROOF.canvas);
    expect(readable(FIREPROOF).hover).not.toBe(FIREPROOF.canvas);
  });
  test("a theme that already reads is left as it is", () => {
    const t = readable({
      ...GRAPHITE,
      dim: "#c8c8c8",
      muted: "#d8d8d8",
      accent: "#ffd0a0",
      blocked: "#ffa080",
    });
    expect(t.dim).toBe("#c8c8c8");
    expect(t.hover).toBe(GRAPHITE.hover);
  });
});

describe("the tab bar at every width a panel can have", () => {
  const WORST: Record<string, null | "dot" | number>[] = [
    { recent: "dot", plans: 12, fixes: 24 },
    { recent: "dot", plans: 12, fixes: 100 },
    {},
  ];
  for (const badges of WORST) {
    test(`six tabs fit from 280 to 400 px with ${JSON.stringify(badges)}`, () => {
      for (let panel = 280; panel <= 400; panel++) {
        const items = shownTabs().map((tab) => ({
          label: tab.label,
          badge: badges[tab.id] ?? null,
        }));
        const bar = tabBar(panel, items);
        const used =
          items.reduce((sum, i) => sum + tabWidth(i.label, i.badge, panel, items), 0) +
          (items.length - 1) * bar.gap +
          2 * bar.pad;
        expect(used, `${panel} px`).toBeLessThanOrEqual(panel - 2 * bar.inset);
      }
    });
  }
});

describe("the reader's contents button", () => {
  test("its hint names the contents and says what a press does", () => {
    expect(contentsHint(true)).toBe("Hide the contents");
    expect(contentsHint(false)).toBe("Show the contents");
  });
});

describe("the keys for the tabs", () => {
  test("digits choose a tab, brackets step, and a key held with ctrl, alt or shift is not ours", () => {
    expect(tabKey("3", {}, IDS, "recent")).toBe("reports");
    expect(tabKey("9", {}, IDS, "recent")).toBeNull();
    expect(tabKey("]", {}, IDS, "recent")).toBe("plans");
    expect(tabKey("[", {}, IDS, "plans")).toBe("recent");
    expect(tabKey("[", {}, IDS, "recent")).toBe("recent");
    expect(tabKey("]", {}, IDS, "files")).toBe("files");
    expect(tabKey("2", { control: true }, IDS, "recent")).toBeNull();
    expect(tabKey("2", { alt: true }, IDS, "recent")).toBeNull();
    expect(tabKey("2", { platform: true }, IDS, "recent")).toBeNull();
    expect(tabKey("a", {}, IDS, "recent")).toBeNull();
  });
  test("no key of a list is a tab key", () => {
    const lists = [
      "a",
      "d",
      "u",
      " ",
      "space",
      "p",
      "r",
      "y",
      "h",
      "j",
      "k",
      "l",
      "/",
      "enter",
      "escape",
      "left",
      "right",
      "up",
      "down",
      "backspace",
    ];
    for (const key of lists) expect(tabKey(key, {}, IDS, "plans")).toBeNull();
  });
});
