// The floating reader, in a real Herdr: Reports lists the store's reports, a press opens one as
// Markdown in a window over the terminal while the terminal keeps the keyboard, the next press
// replaces it, Close closes it, and the window follows the note on disk.
//
// It needs `herdr-app` and Linux (`src/test/notes-instance.ts`); with them, an instance that does not start
// fails the spec rather than skipping it.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
} from "../test/notes-instance.ts";

const ALPHA = "# Alpha report\n\nThe quick brown fox jumps over the lazy dog.\n";
const BETA = "# Beta report\n\nNothing to see in this one.\n";
const ALPHA_AGAIN = "# Alpha report\n\nThe slow green turtle walks under the busy bridge.\n";

/** The heading's line and the first paragraph's, below the reader's header. */
const HEADING = { top: 4, height: 30 };
const LINE = 49;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!canStart)(named("the floating reader"), () => {
  let h: NotesInstance;
  let shots = 0;

  beforeAll(async () => {
    h = await startNotes({ notes: { "reports/beta.md": BETA, "plans/x/HANDOFF.md": "# Plan\n" } });
    // Written last, so it is the newest: the first row.
    await pause(50);
    h.writeNote("reports/alpha.md", ALPHA);
  }, 180_000);

  afterAll(() => h?.stop(), 60_000);

  const overlays = () => h.status().overlays;
  /** What is drawn on a line of the reader's body, as bright pixels. */
  const ink = (top: number, height: number) => {
    const at = h.inWindow(0, top);
    return readShot(h.shot(`window-${++shots}`)).ink({ x: at.x, y: at.y, width: 420, height });
  };
  const line = () => ink(LINE - 8, 16);

  test("pressing a report opens it in a window, and the terminal keeps the keyboard", async () => {
    // The list is drawn once the store is linked and read.
    await h.until(() => (h.click(h.row(0)), overlays().length === 1), 15_000);
    const status = h.status();
    expect(status.overlays).toEqual(["notes"]);
    expect(status.errors).toEqual([]);
    h.key("echo typed-after-open");
    expect(await h.until(() => h.read().includes("echo typed-after-open"))).toBe(true);
  });

  test("the note is drawn as Markdown: a heading over its paragraph", async () => {
    await pause(500);
    expect(ink(HEADING.top, HEADING.height)).toContain("1");
    expect(line()).toContain("1");
  });

  test("a drag across the words leaves the window where it was; the title bar drags it", async () => {
    h.drag(h.inWindow(2, LINE), h.inWindow(160, LINE + 40));
    await pause(500);
    expect(h.spot()).toBeNull();
    const from = h.onTitle(300);
    h.drag(from, { x: from.x - 60, y: from.y + 30 });
    expect(await h.until(() => h.spot())).toEqual({
      x: h.window.x + 2 - 60,
      y: h.window.y + 2 + 30,
    });
  });

  // Herdr 0.1.21: a press the window's body stops never selects (the TextView never hears it), and
  // one it lets through drags the window while it selects. This holds until Herdr changes that.
  test.fails("Herdr 0.1.21: a drag across the words copies them", async () => {
    h.clearClipboard();
    h.drag(h.inWindow(2, LINE), h.inWindow(160, LINE));
    h.key("-M", "ctrl", "c", "-m", "ctrl");
    expect(await h.until(() => h.clipboard().includes("quick brown"), 3000)).toBe(true);
  });

  test("a rewritten note is drawn again", async () => {
    const before = line();
    h.writeNote("reports/alpha.md", ALPHA_AGAIN);
    expect(await h.until(() => line() !== before, 10_000)).toBe(true);
    expect(overlays()).toEqual(["notes"]);
    expect(h.status().errors).toEqual([]);
  });

  test("pressing another report replaces the window, and Close closes it", async () => {
    const alpha = line();
    h.click(h.row(1));
    expect(await h.until(() => line() !== alpha)).toBe(true);
    expect(overlays()).toEqual(["notes"]);
    h.click(h.close());
    expect(await h.until(() => overlays().length === 0)).toBe(true);
  });

  test("a deleted note closes the window", async () => {
    h.click(h.row(0));
    expect(await h.until(() => overlays().length === 1)).toBe(true);
    h.removeNote("reports/alpha.md");
    expect(await h.until(() => overlays().length === 0, 15_000)).toBe(true);
    expect(h.status().errors).toEqual([]);
  });
});
