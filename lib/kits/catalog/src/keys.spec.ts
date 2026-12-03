import { describe, expect, test } from "vitest";
import { isBindable, ringStep } from "@agents/kit-core/paint/keys.ts";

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
