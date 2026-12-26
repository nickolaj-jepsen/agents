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
