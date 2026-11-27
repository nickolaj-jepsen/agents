// The docked reader. Pure parts first: whether the dock fits beside a terminal that keeps its least
// width, which section is at the top, what the saved state restores, and what the layout file
// must hold (a closed dock takes no space; the other blocks stay as they were). Then, in a real
// Herdr: the reader opens floating the first time, Dock moves it beside the terminal, Float moves
// it back to the same note and place, a note pressed while docked replaces the docked one, text
// is selected and copied by mouse, the mode is stored, and a shrunk app window reopens a floating
// reader on screen. It needs `herdr-app` and Linux; with them, an instance that doesn't start fails.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
} from "../test/notes-instance.ts";
import { LABELS_NEED, READER_HEAD, READER_PAD } from "../mods/notes/ui.js";
import { readerBox } from "../mods/notes/readers/contents.pure.js";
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
    if (!plan.ok)
      expect(plan.text).toMatch(
        /^Not enough room to dock: the terminal keeps \d+px and the dock needs \d+px\. Widen the window or close the side panel\.$/,
      );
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
      "window",
      "workqueue-feed",
      "notes-feed",
    ]);
    expect((find(layout, "window")?.children ?? []).map((c) => c.id)).toEqual([
      "tabs",
      "workspace",
    ]);
  });
});

// ---- in a real Herdr ----

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const LONG = `# Long report\n\nIntro words.\n\n${Array.from(
  { length: 30 },
  (_, i) =>
    `## Section ${String(i + 1).padStart(2, "0")}\n\n${`Words of section ${i + 1} go on here. `.repeat(14)}\n`,
).join("\n")}`;
const ALPHA =
  "# Alpha report\n\nThe quick brown fox jumps over the lazy dog.\n\n## Second part\n\nMore words.\n";
const BETA = "# Beta report\n\nNothing to see in this one.\n";
const SIZE = { width: 1800, height: 1000 };

describe.skipIf(!canStart)(named("the docked reader"), () => {
  let h: NotesInstance;
  let n = 0;
  const shot = () => readShot(h.shot(`dock-${++n}`));
  const overlays = () => h.status().overlays;
  const enter = () => h.key("-k", "Return");
  /** A press in the reader takes the keys; the terminal gets them back. */
  const toTerminal = () => h.sh("app", "do", "pane.focus", JSON.stringify({ terminal: "t1" }));
  /** The terminal's columns, asked of the shell in it. */
  const cols = async () => {
    toTerminal();
    h.key("echo COLS=$(tput cols)");
    enter();
    const ok = await h.until(() => /COLS=\d+\n/.test(h.read()));
    expect(ok).toBeTruthy();
    return Number([...h.read().matchAll(/COLS=(\d+)\n/g)].pop()![1]);
  };
  /** The terminal's columns once `ok` holds of them, asked again for up to 10 s; the last asked. */
  const colsWhen = async (ok: (cols: number) => boolean) => {
    const end = Date.now() + 10_000;
    let now = await cols();
    while (!ok(now) && Date.now() < end) {
      await pause(300);
      now = await cols();
    }
    return now;
  };
  /**
   * Whether the floating reader is drawn where a window of `size` puts it: its Dock's label is
   * there, below the terminal's own buttons, which a window still at the old size's place doesn't
   * reach.
   */
  const windowAt = (size: { width: number; height: number }) => {
    const box = readerBox(size);
    const dock = { x: box.x + 1 + box.width - 109, y: box.y + 1 + READER_HEAD / 2 };
    const png = shot();
    const label = { x: dock.x - 18, y: dock.y - 3, width: 36, height: 7 };
    return png.width === size.width && png.ink(label).includes("1");
  };
  /** A strip of the docked reader's body from its top, as ink. */
  const dockTop = (height = 30) => {
    const at = h.dock().body(0, -READER_PAD.y);
    return shot().ink({ x: at.x, y: at.y, width: 220, height });
  };
  const floatTop = (height = 30) => {
    const at = h.inWindow(0, -READER_PAD.y);
    return shot().ink({ x: at.x, y: at.y, width: 220, height });
  };

  beforeAll(async () => {
    h = await startNotes({ notes: { "reports/beta.md": BETA }, size: SIZE });
    await pause(50);
    h.writeNote("reports/alpha.md", ALPHA);
    await pause(50);
    h.writeNote("reports/zlong.md", LONG);
  }, 900_000);
  afterAll(() => h?.stop(), 60_000);

  // Rows, newest first: zlong, alpha, beta.
  test("with nothing stored the reader opens floating, with its contents open", async () => {
    expect(h.shared()["notes.reader"]).toBeUndefined();
    await h.until(
      () => (h.click(h.tab("reports")), h.click(h.row(0)), overlays().length === 1),
      15_000,
    );
    expect(overlays()).toEqual(["notes"]);
  });

  let before = 0;
  let floatedTop = "";
  test("Dock moves it beside the terminal: no window, a narrower terminal that takes keys", async () => {
    // Section 03 at the top of the floating reader, by the contents panel.
    h.click(h.entry(2));
    await pause(800);
    floatedTop = floatTop();
    expect(floatedTop).toContain("1");
    toTerminal();
    before = await cols();
    h.click(h.dockButton());
    expect(await h.until(() => overlays().length === 0 && h.status().errors.length === 0)).toBe(
      true,
    );
    expect(h.shared()["notes.reader"]?.mode).toBe("docked");
    expect(await colsWhen((now) => now < before)).toBeLessThan(before);
    h.key("echo typed-in-the-terminal");
    expect(await h.until(() => h.read().includes("echo typed-in-the-terminal"))).toBe(true);
  });

  test("the docked contents panel starts closed, opens, and jumps to a heading", async () => {
    const closed = shot();
    const text = h.dock().body(0, 0);
    expect(closed.ink({ x: h.dock().left + 4, y: text.y, width: 100, height: 60 })).not.toBe("");
    h.click(h.dock().toggle);
    // Over the text: the panel's words are now where the body's were.
    const under = { x: h.dock().left + 4, y: text.y + 60, width: 180, height: 40 };
    expect(await h.until(() => shot().ink(under) !== closed.ink(under), 10_000)).toBe(true);
    const top = dockTop();
    h.click(h.dock().entry(7)); // Section 08
    expect(await h.until(() => dockTop() !== top, 10_000)).toBe(true);
  });

  test("Float comes back to the same note, at the section that was at the top", async () => {
    h.click(h.dock().toggle);
    h.click(h.dock().entry(2)); // Section 03, as before the move
    expect(await h.until(() => dockTop().includes("1"), 10_000)).toBe(true);
    h.click(h.dock().float);
    expect(await h.until(() => overlays().length === 1)).toBe(true);
    expect(h.shared()["notes.reader"]?.mode).toBe("floating");
    expect(await h.until(() => floatTop() === floatedTop, 10_000)).toBe(true);
    expect(await colsWhen((n) => n === before)).toBe(before);
  });

  test("changing the panel's tab leaves a docked reader where it is", async () => {
    h.click(h.dockButton());
    await h.until(() => overlays().length === 0);
    await pause(500);
    const top = dockTop();
    h.sh("app", "do", "layout.select", JSON.stringify({ stack: "panel-body", child: "changes" }));
    await pause(800);
    expect(dockTop()).toBe(top);
    h.sh("app", "do", "layout.select", JSON.stringify({ stack: "panel-body", child: "notes" }));
    await pause(800);
  });

  test("a note pressed while docked replaces the docked one, and no window opens", async () => {
    const top = dockTop();
    h.click(h.row(1)); // alpha
    expect(await h.until(() => dockTop() !== top, 10_000)).toBe(true);
    expect(overlays()).toEqual([]);
    expect(h.status().errors).toEqual([]);
  });

  test("text in the dock is selected and copied by mouse", async () => {
    h.clearClipboard();
    const y = 158 - 66 + 0; // the first paragraph, below the heading
    const from = h.dock().body(0, y - (READER_HEAD + READER_PAD.y) + 8 - 8);
    h.drag({ x: from.x + 2, y: from.y }, { x: from.x + 260, y: from.y });
    h.key("-M", "ctrl", "c", "-m", "ctrl");
    expect(await h.until(() => h.clipboard().includes("quick brown"))).toBe(true);
  });

  test("Close gives the terminal its width back and the mode stays docked", async () => {
    h.click(h.dock().close);
    expect(await colsWhen((n) => n === before)).toBe(before);
    expect(h.shared()["notes.reader"]?.mode).toBe("docked");
    h.click(h.row(2));
    expect(await colsWhen((n) => n < before)).toBeLessThan(before);
    expect(overlays()).toEqual([]);
  });

  test("Float, then the app's window shrinks: the reader opens again on screen at the new size", async () => {
    h.click(h.dock().float);
    expect(await h.until(() => overlays().length === 1)).toBe(true);
    const small = { width: 1100, height: 700 };
    h.resize(small);
    expect(await h.until(() => windowAt(small), 15_000)).toBe(true);
    expect(overlays()).toEqual(["notes"]);
    const box = readerBox(small);
    const png = shot();
    expect(png.width).toBe(small.width);
    // Its header's words are where the new size puts the window, which the old place isn't.
    const head = png.ink({ x: box.x, y: box.y, width: box.width, height: READER_HEAD });
    expect(head).toContain("1");
    expect(box.x + box.width).toBeLessThanOrEqual(small.width);
    // Not the old window, clipped: beside the new one, before the panel, nothing is drawn.
    expect(
      png.ink({ x: box.x + box.width + 4, y: box.y + 2, width: 6, height: READER_HEAD }),
    ).not.toContain("1");
  });

  test("Dock where the terminal would be squeezed says so in words and moves nothing", async () => {
    const o = readerBox({ width: 1100, height: 700 });
    // The line the words are drawn in, under the header: dim ink there, none before the press.
    const noticeAt = () => {
      const png = shot();
      let marks = "";
      for (let y = o.y + 1 + READER_HEAD + 2; y < o.y + 1 + READER_HEAD + 20; y++)
        for (let x = o.x + 40; x < o.x + o.width - 40; x++)
          marks += png.light(x, y) > 70 ? "1" : "0";
      return marks;
    };
    expect(noticeAt()).not.toContain("1");
    // An icon where the window is too narrow for its words.
    const dock = o.width < LABELS_NEED ? 57 : 109;
    h.click({ x: o.x + o.width - dock, y: o.y + 1 + READER_HEAD / 2 });
    expect(await h.until(() => noticeAt().includes("1"), 10_000)).toBe(true);
    expect(overlays()).toEqual(["notes"]);
    expect(h.shared()["notes.reader"]?.mode).toBe("floating");
  });

  test("docked, an app window that gets too narrow floats the reader again", async () => {
    h.resize(SIZE);
    // The window opens again where the app's new size puts it; Dock is pressed there.
    // At its new place in two looks in a row: the first may be a window about to be opened again.
    expect(await h.still(() => (windowAt(SIZE) ? "there" : ""), "")).toBe("there");
    h.click(h.dockButton());
    expect(await h.until(() => overlays().length === 0, 8000)).toBe(true);
    h.resize({ width: 1100, height: 700 });
    expect(await h.until(() => overlays().length === 1, 10_000)).toBe(true);
    expect(h.shared()["notes.reader"]?.mode).toBe("floating");
    expect(h.status().errors).toEqual([]);
  });
});
