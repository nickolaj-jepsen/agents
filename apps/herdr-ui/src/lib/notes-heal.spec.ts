import { describe, expect, test } from "vitest";
import { LONGEST, createHeal, waitAfter } from "../mods/notes/heal.pure.js";

/** Plays a copy that starts a draw it never ends at each ask, over `seconds`; when it was asked. */
function failing(seconds: number, key = () => "a") {
  const heal = createHeal();
  const asked: number[] = [];
  heal.begin(0);
  for (let ms = 250; ms <= seconds * 1000; ms += 250) {
    if (heal.mend(ms, key())) {
      asked.push(ms);
      heal.begin(ms); // the new draw is interrupted again
    }
  }
  return asked;
}

describe("a draw that did not end", () => {
  test("is asked for again within about a second, then after 2, 4 and up to 30 s", () => {
    expect(waitAfter(1)).toBe(1000);
    expect(waitAfter(2)).toBe(2000);
    expect(waitAfter(4)).toBe(8000);
    expect(waitAfter(20)).toBe(LONGEST);
    expect(failing(200).slice(0, 5)).toEqual([1000, 3000, 7000, 15_000, 31_000]);
  });

  test("burns little once it keeps failing", () => {
    expect(failing(300).length).toBeLessThanOrEqual(14);
  });

  test("is not asked while the draw it knows about has not had its wait", () => {
    const heal = createHeal();
    heal.begin(100);
    expect(heal.mend(600)).toBe(false);
    expect(heal.mend(1100)).toBe(true);
    // The ask was not drawn yet: the next one waits as long again, and does not count a failure.
    expect(heal.mend(1600)).toBe(false);
    expect(heal.mend(2100)).toBe(true);
  });

  test("starts over after a draw that ended", () => {
    const heal = createHeal();
    heal.begin(0);
    expect(heal.mend(1000)).toBe(true);
    heal.begin(1000);
    expect(heal.mend(4000)).toBe(true); // second failure: waited 2 s
    heal.begin(4000);
    heal.end();
    expect(heal.mend(5000)).toBe(false);
    heal.begin(5000); // fails again: the first wait, not the third
    expect(heal.mend(6000)).toBe(true);
  });

  test("starts over when what is drawn changes", () => {
    let key = "a";
    const heal = createHeal();
    heal.begin(0);
    for (const at of [1000, 3000, 7000]) {
      expect(heal.mend(at, key)).toBe(true);
      heal.begin(at);
    }
    key = "b"; // the tab changed: the draw of it that follows is the first
    heal.begin(7500);
    expect(heal.mend(7750, key)).toBe(false);
    expect(heal.mend(8500, key)).toBe(true);
  });
});

test("rows the new draw no longer has are not asked for, and rows that fail again wait longer", () => {
  const heal = createHeal();
  heal.begin(0);
  expect(heal.mend(1000)).toBe(true);
  heal.drop(); // the new draw, which has the list again
  heal.begin(1000);
  expect(heal.mend(2500)).toBe(false);
  expect(heal.mend(3000)).toBe(true);
  heal.drop(); // the new draw, without a list
  for (let ms = 3250; ms < 60_000; ms += 250) expect(heal.mend(ms)).toBe(false);
});

describe("a draw that ends", () => {
  test("is never asked for again, however long it is watched", () => {
    const heal = createHeal();
    let asks = 0;
    for (let ms = 0; ms < 120_000; ms += 250) {
      if (ms % 5000 === 0) {
        heal.begin(ms);
        heal.end();
      }
      if (heal.mend(ms, ms < 60_000 ? "a" : "b")) asks++;
    }
    expect(asks).toBe(0);
  });
});

// In a real Herdr: the mod's own copy in the instance is made to overrun its first draw, which
// Herdr stops where nothing can catch it. `status().errors` stays empty, so the strip is read from
// the picture, without the guard (`rawShot`) in these cases and only in these.
import { afterEach } from "vitest";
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
