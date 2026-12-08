import { describe, expect, test } from "vitest";
import {
  afterKeys,
  bindRing,
  isBindable,
  isSeatRest,
  keyAddress,
  ringKey,
  ringLanding,
  ringSettled,
  ringStep,
  SEAT,
  seated,
} from "@agents/kit-core/paint/keys.ts";

describe("a key in a site whose focus the kit draws", () => {
  test("a punctuation mark is a key a site binds", () => {
    expect(isBindable("?")).toBe(true);
    expect(isBindable("/")).toBe(true);
    expect(isBindable("~")).toBe(true);
  });

  test("so are a lowercase letter and a digit, but not a capital, a space or a word", () => {
    expect(isBindable("w")).toBe(true);
    expect(isBindable("7")).toBe(true);
    expect(isBindable("W")).toBe(false);
    expect(isBindable(" ")).toBe(false);
    expect(isBindable("ab")).toBe(false);
    expect(isBindable("é")).toBe(false);
  });

  test("Tab and the arrows step the focus, Enter acts", () => {
    expect(ringStep({ key: "tab" })).toEqual({ by: 1 });
    expect(ringStep({ key: "tab", shift: true })).toEqual({ by: -1 });
    expect(ringStep({ key: "up" })).toEqual({ by: -1 });
    expect(ringStep({ key: "left" })).toEqual({ by: -1 });
    expect(ringStep({ key: "down" })).toEqual({ by: 1 });
    expect(ringStep({ key: "right" })).toEqual({ by: 1 });
    expect(ringStep({ key: "return" })).toEqual({ enter: true });
  });

  test("Escape, a bound key, a modified key and Shift+Enter go on to the engine", () => {
    expect(ringStep({ key: "escape" })).toBeUndefined();
    expect(ringStep({ key: "?", shift: true })).toBeUndefined();
    expect(ringStep({ key: "a" })).toBeUndefined();
    expect(ringStep({ key: "return", shift: true })).toBeUndefined();
    expect(ringStep({ key: "down", meta: true })).toBeUndefined();
    expect(ringStep({ key: "tab", ctrl: true })).toBeUndefined();
  });
});

describe("a key in a site that drew its ring", () => {
  const site = () => {
    const done: string[] = [];
    const k = {};
    const bound = bindRing(k, () => done.push("enter"), [
      { key: "?", press: () => done.push("?") },
      { key: "/", press: () => done.push("/") },
      { key: "j", press: () => done.push("j") },
      { key: "Enter", press: () => done.push("Enter") },
    ]);
    const move = (by: -1 | 1) => done.push(`move ${by}`);
    return { done, k, bound, move };
  };

  test("a `?` or `/` it binds is bound, and its key presses it through the kit", async () => {
    const { done, k, bound, move } = site();
    expect(bound.map((b) => b.key)).toEqual(["?", "/", "j"]);
    // The engine spells `?` with the Shift it was typed with.
    expect(ringKey({ key: "?", shift: true, component: "Pane" }, k, move)).toBe(true);
    expect(ringKey({ key: "/", component: "AbovePrompt" }, k, move)).toBe(true);
    await ringSettled();
    expect(done).toEqual(["?", "/"]);
  });

  test("Tab and the arrows step, Enter runs the ring's action, in the order they came", async () => {
    const { done, k, move } = site();
    for (const key of ["tab", "down", "up", "return", "j"])
      expect(ringKey({ key, component: "Pane" }, k, move)).toBe(true);
    expect(ringKey({ key: "tab", shift: true }, k, move)).toBe(true);
    await ringSettled();
    expect(done).toEqual(["move 1", "move 1", "move -1", "enter", "j", "move -1"]);
  });

  test("a key that fails does not hold up the keys after it", async () => {
    const done: string[] = [];
    const k = {};
    bindRing(k, () => {
      throw new Error("gone");
    });
    expect(ringKey({ key: "return" }, k, () => undefined)).toBe(true);
    expect(ringKey({ key: "down" }, k, () => done.push("moved"))).toBe(true);
    await ringSettled();
    expect(done).toEqual(["moved"]);
  });

  test("Escape, a key at the prompt, a modified or unbound key, and a site with no ring go on", async () => {
    const { done, k, move } = site();
    expect(ringKey({ key: "escape", component: "Pane" }, k, move)).toBe(false);
    expect(ringKey({ key: "return", component: "Prompt" }, k, move)).toBe(false);
    expect(ringKey({ key: "tab", component: "Prompt" }, k, move)).toBe(false);
    expect(ringKey({ key: "?", component: "Prompt" }, k, move)).toBe(false);
    expect(ringKey({ key: "j", ctrl: true }, k, move)).toBe(false);
    expect(ringKey({ key: "j", shift: true }, k, move)).toBe(false);
    expect(ringKey({ key: "x" }, k, move)).toBe(false);
    expect(ringKey({ key: "space" }, k, move)).toBe(false);
    expect(ringKey({ key: "tab" }, undefined, move)).toBe(false);
    expect(ringKey({ key: "tab" }, {}, move)).toBe(false);
    await ringSettled();
    expect(done).toEqual([]);
  });
});

describe("the engine's ring landing in a site whose ring rests on nothing", () => {
  test("on the ring's first key or the engine's own stop, a key read with others stepped it", async () => {
    const done: number[] = [];
    expect(ringLanding(keyAddress("j"), true, (by) => done.push(by))).toBe(true);
    expect(ringLanding(undefined, true, (by) => done.push(by))).toBe(true);
    await ringSettled();
    expect(done).toEqual([1, -1]);
  });

  test("on a row, or into a site that did not hold the keys, it is no step", async () => {
    const done: number[] = [];
    expect(ringLanding("row:2", true, (by) => done.push(by))).toBe(false);
    expect(ringLanding(keyAddress("j"), false, (by) => done.push(by))).toBe(false);
    expect(ringLanding(undefined, false, (by) => done.push(by))).toBe(false);
    await ringSettled();
    expect(done).toEqual([]);
  });
});

describe("the engine's ring in a pane seated full, which raises no ui.key", () => {
  test("a landing beside its rest is a step, held or not, and the rest itself none", async () => {
    const done: number[] = [];
    expect(ringLanding(SEAT.down, false, (by) => done.push(by))).toBe(true);
    expect(ringLanding(SEAT.up, true, (by) => done.push(by))).toBe(true);
    expect(ringLanding(SEAT.rest, true, (by) => done.push(by))).toBe(false);
    await ringSettled();
    expect(done).toEqual([1, -1]);
    expect(isSeatRest(SEAT.rest)).toBe(true);
    expect(isSeatRest(SEAT.down)).toBe(false);
  });
});

describe("the engine's ring on a band row's seat, for keys read at once", () => {
  test("a landing that gives the row the keys goes on to the seat's rest", () => {
    const e = { component: "AbovePrompt", plugin: "notes", element: "notes:dismiss" };
    expect(seated(e)).toEqual({ ...e, element: SEAT.rest });
  });

  test("Enter pressed on the rest runs behind the step read before it", async () => {
    const done: string[] = [];
    const step = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      done.push("step");
    };
    expect(ringLanding(SEAT.down, true, step)).toBe(true);
    await afterKeys(() => done.push("enter"));
    expect(done).toEqual(["step", "enter"]);
  });
});
