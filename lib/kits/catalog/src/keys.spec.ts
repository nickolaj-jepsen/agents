import { describe, expect, test } from "vitest";
import { isBindable, ringStep } from "@agents/kit-core/paint/keys.ts";

describe("a key in a site whose focus the kit draws", () => {
  test("a punctuation mark is a key a site binds", () => {
    expect(isBindable("?")).toBe(true);
    expect(isBindable("/")).toBe(true);
    expect(ringStep({ key: "?", shift: true }, ["?", "/"])).toEqual({ key: "?" });
    expect(ringStep({ key: "/" }, ["?", "/"])).toEqual({ key: "/" });
  });

  test("a letter or a digit is one too, a letter matched without its Shift", () => {
    expect(isBindable("w")).toBe(true);
    expect(isBindable("7")).toBe(true);
    expect(isBindable("W")).toBe(false);
    expect(ringStep({ key: "W", shift: true }, ["w"])).toEqual({ key: "w" });
  });

  test("a space, a word or a key the site leaves alone is not", () => {
    expect(isBindable(" ")).toBe(false);
    expect(isBindable("ab")).toBe(false);
    expect(ringStep({ key: "x" }, ["?"])).toBeUndefined();
    expect(ringStep({ key: " " }, [])).toBeUndefined();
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

  test("Escape, a modified key and Shift+Enter go on to the engine", () => {
    expect(ringStep({ key: "escape" })).toBeUndefined();
    expect(ringStep({ key: "return", shift: true })).toBeUndefined();
    expect(ringStep({ key: "?", ctrl: true }, ["?"])).toBeUndefined();
    expect(ringStep({ key: "down", meta: true })).toBeUndefined();
  });
});
