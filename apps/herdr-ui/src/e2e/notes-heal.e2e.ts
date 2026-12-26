import { afterEach, describe, expect, test } from "vitest";
import {
  canStart,
  named,
  readShot,
  startNotes,
  stripIn,
  type NotesInstance,
} from "../test/notes-instance.ts";

const REPORT = "# Tide tables\n\nThe quick brown fox jumps over the lazy dog.\n";

describe.skipIf(!canStart)(named("a first draw Herdr stopped"), () => {
  let h: NotesInstance | undefined;
  afterEach(() => h?.stop({ guard: false }), 60_000);
  let n = 0;
  const gone = () => !stripIn(h!.rawShot(`heal-${++n}`));
  /** A box of a new shot from `at` as bright pixels: the words drawn there. */
  const inkAt = (at: { x: number; y: number }, width: number, height: number) =>
    readShot(h!.rawShot(`heal-${++n}`)).ink({ x: at.x, y: at.y, width, height });
  /** Whether the box holds words, other than what lay there before (`was`). */
  const words = (at: { x: number; y: number }, was: string) => () => {
    const now = inkAt(at, 300, 20);
    return now.includes("1") && now !== was;
  };

  test("the panel is drawn within 3 seconds", async () => {
    h = await startNotes({ notes: { "reports/tide.md": REPORT } });
    h.slowFirstDraw("panel");
    // Herdr reloads the changed copy, and its first draw is stopped.
    expect(await h.until(() => !gone(), 15_000)).toBe(true);
    expect(await h.until(gone, 3000)).toBe(true);
    expect(h.list().includes("1")).toBe(true);
  }, 120_000);

  test("a virtual list whose rows were stopped, which is blank without a strip, is drawn again", async () => {
    const notes = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`reports/tide-${i}.md`, REPORT]),
    );
    h = await startNotes({ notes });
    // Below the filter's chips, which are drawn with the rest of the tab and stay.
    const { x, y } = h.row(1);
    const rows = () =>
      readShot(h!.rawShot(`heal-${++n}`))
        .ink({ x, y, width: 200, height: 200 })
        .includes("1");
    expect(await h.until(rows, 15_000)).toBe(true);
    // Past the draws that the store's first load asks for by itself, which would end the case early.
    h.slowFirstDraw("rows", 2500);
    expect(await h.until(() => !rows(), 15_000)).toBe(true);
    expect(await h.until(rows, 6000)).toBe(true);
  }, 120_000);

  test("the floating reader is drawn within 3 seconds", async () => {
    h = await startNotes({ notes: { "reports/tide.md": REPORT } });
    expect(await h.showTab("reports")).toBe(true);
    const before = h.list();
    h.slowFirstDraw("window");
    // Herdr reloads the changed copy, back on Recent: a press before that is lost.
    expect(await h.still(h.list, before, 20_000)).not.toBeNull();
    expect(await h.showTab("reports")).toBe(true);
    const at = h.inWindow(0, 0);
    const was = inkAt(at, 300, 20);
    h.click(h.row(0));
    expect(await h.until(() => !gone(), 15_000)).toBe(true);
    expect(await h.until(gone, 3000)).toBe(true);
    // The strip is gone also when the window closed: the note's words are in the window.
    expect(await h.until(() => h!.status().overlays.length === 1 && words(at, was)(), 3000)).toBe(
      true,
    );
  }, 120_000);

  test("the docked reader is drawn within 3 seconds", async () => {
    h = await startNotes({ notes: { "reports/tide.md": REPORT } });
    expect(await h.showTab("reports")).toBe(true);
    const before = h.list();
    h.slowFirstDraw("dock");
    // Herdr reloads the changed copy, back on Recent: a press before that is lost.
    expect(await h.still(h.list, before, 20_000)).not.toBeNull();
    expect(await h.showTab("reports")).toBe(true);
    const at = h.dock().body(0, 0);
    const was = inkAt(at, 300, 20);
    h.click(h.row(0));
    expect(await h.until(() => h!.status().overlays.length > 0, 15_000)).toBe(true);
    h.click(h.dockButton());
    expect(await h.until(() => !gone(), 15_000)).toBe(true);
    expect(await h.until(gone, 3000)).toBe(true);
    // The strip is gone also when the dock closed: the note's words are in the dock.
    expect(await h.until(words(at, was), 3000)).toBe(true);
    expect(h.shared()["notes.reader"]?.mode).toBe("docked");
  }, 120_000);
});
