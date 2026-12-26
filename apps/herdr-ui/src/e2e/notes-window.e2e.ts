// The floating reader, in a real Herdr: Reports lists the store's reports, a press opens one as
// Markdown in a window over the terminal while the terminal keeps the keyboard, the next press
// replaces it, Enter in the list does too and keeps the keys there, Close closes it, and the window
// follows the note on disk.
//
// What the window draws is told apart by its pixels: the same words draw the same pixels, so a note
// is known by comparing it with another drawn before it, and a heading by the same words without `#`.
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
/** Beta's words, without the heading's `#`. */
const PLAIN = "Beta report\n\nNothing to see in this one.\n";

/** The first paragraph's line, below the reader's header. */
const LINE = 49;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!canStart)(named("the floating reader"), () => {
  let h: NotesInstance;
  let shots = 0;
  /** The body's first lines as drawn for each note, once each was seen. */
  const drawn = { alpha: "", beta: "", plain: "" };

  beforeAll(async () => {
    h = await startNotes({ notes: { "reports/beta.md": BETA, "plans/x/HANDOFF.md": "# Plan\n" } });
    // Newest first: alpha (row 0), plain (row 1), beta (row 2).
    await pause(50);
    h.writeNote("reports/plain.md", PLAIN);
    await pause(50);
    h.writeNote("reports/alpha.md", ALPHA);
  }, 900_000);

  afterAll(() => h?.stop(), 60_000);

  const overlays = () => h.status().overlays;
  /** The top of the reader's body, as bright pixels: the same for the same words drawn. */
  const body = () => {
    const at = h.inWindow(0, 0);
    return readShot(h.shot(`window-${++shots}`)).ink({ x: at.x, y: at.y, width: 420, height: 64 });
  };
  /** The body once it holds still and has ink, and is none of `not`; "" if it never does. */
  const settled = async (not: string[] = []) => {
    let last = "";
    return h.until(() => {
      const now = body();
      const still = now === last && now.includes("1") && !not.includes(now);
      last = now;
      return still ? now : "";
    }, 15_000);
  };
  const enter = () => h.key("-k", "Return");
  const copy = () => h.key("-M", "ctrl", "c", "-m", "ctrl");

  test("a report's row shows the note's heading, read in Herdr, and not its file name", async () => {
    // "beta" ends before 50 px of its row; "Beta report" goes on past it.
    const past = () => {
      const at = h.row(2);
      // The title is the row's first line: 20 px at 10 px under its top, the row's middle being 34 px down.
      const box = { x: at.x - 72 + 50, y: at.y - 24, width: 35, height: 20 };
      return readShot(h.shot(`title-${++shots}`)).ink(box);
    };
    h.click(h.tab("reports"));
    expect(await h.until(() => past().includes("1"), 15_000)).toBe(true);
  });

  test("control: the instance's clipboard holds what is put on it", async () => {
    h.setClipboard("notes clipboard control");
    expect(await h.until(() => h.clipboard() === "notes clipboard control")).toBe(true);
  });

  test("control: Ctrl+C copies words selected in the panel's search field", async () => {
    h.click(h.search());
    h.key("copied from the field");
    h.key("-M", "ctrl", "a", "-m", "ctrl");
    copy();
    expect(await h.until(() => h.clipboard().includes("copied from the field"))).toBe(true);
    // Escape clears the field, then leaves it.
    h.key("-k", "Escape");
    h.key("-k", "Escape");
  });

  test("pressing a report opens it in a window, and the terminal keeps the keyboard", async () => {
    // The list is drawn once the store is linked and read.
    // Recent is the first tab: Reports is pressed first.
    await h.until(
      () => (h.click(h.tab("reports")), h.click(h.row(2)), overlays().length === 1),
      15_000,
    );
    const status = h.status();
    expect(status.overlays).toEqual(["notes"]);
    expect(status.errors).toEqual([]);
    h.key("echo typed-after-open");
    expect(await h.until(() => h.read().includes("echo typed-after-open"))).toBe(true);
  });

  test("a drag across the words leaves the window where it was; the title bar drags it", async () => {
    h.drag(h.inWindow(2, LINE), h.inWindow(160, LINE + 40));
    await pause(500);
    expect(h.spot()).toBeNull();
    const from = h.onTitle(300);
    h.drag(from, { x: from.x - 60, y: from.y + 30 });
    expect(await h.until(() => h.spot())).toEqual({
      x: h.window.x + 1 - 60,
      y: h.window.y + 1 + 30,
    });
  });

  // Herdr 0.1.21: a press the window's body stops never selects (the TextView never hears it), and
  // one it lets through drags the window while it selects. This fails while the clipboard stays
  // empty after the drag, which the controls above show is not the harness; it holds until Herdr
  // changes that.
  test.fails("Herdr 0.1.21: a drag across the words copies them", async () => {
    h.clearClipboard();
    h.drag(h.inWindow(2, LINE), h.inWindow(160, LINE));
    copy();
    expect(await h.until(() => h.clipboard() !== "", 3000)).toBe(true);
  });

  test("the note is drawn as Markdown: the same words without the heading draw otherwise", async () => {
    drawn.beta = await settled();
    expect(drawn.beta).not.toBe("");
    h.click(h.row(1));
    drawn.plain = await settled([drawn.beta]);
    expect(drawn.plain).not.toBe("");
    expect(overlays()).toEqual(["notes"]);
  });

  test("a note rewritten to another's words is drawn as that one", async () => {
    h.click(h.row(0));
    drawn.alpha = await settled([drawn.beta, drawn.plain]);
    expect(drawn.alpha).not.toBe("");
    h.writeNote("reports/alpha.md", BETA);
    expect(await h.until(() => body() === drawn.beta, 10_000)).toBe(true);
    expect(overlays()).toEqual(["notes"]);
    expect(h.status().errors).toEqual([]);
  });

  test("Enter in the list replaces the note and keeps the keys in the list", async () => {
    h.key("echo before-keys");
    expect(await h.until(() => h.read().includes("echo before-keys"))).toBe(true);
    // A press on the tab gives the list the keys; the cursor is on alpha, pressed last.
    h.click(h.tab("reports"));
    h.key("j");
    enter();
    expect(await h.until(() => body() === drawn.plain, 10_000)).toBe(true);
    h.key("k");
    enter();
    expect(await h.until(() => body() === drawn.beta, 10_000)).toBe(true);
    expect(overlays()).toEqual(["notes"]);
    expect(h.read()).not.toMatch(/before-keys[jk]/);
  });

  test("Close closes the window", async () => {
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
