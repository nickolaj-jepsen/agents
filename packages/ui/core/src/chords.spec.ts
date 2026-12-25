import { describe, expect, it } from "vitest";
import { CHORDS, chordKey, type ChordName } from "./chords.ts";

const names = Object.keys(CHORDS) as ChordName[];

describe("chords", () => {
  it("gives no two mods the same key", () => {
    const keys = names.map(chordKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("ends every chord in one lowercase letter, which the engine reads as one key", () => {
    for (const name of names) expect(chordKey(name)).toMatch(/^ctrl\+x [a-z]$/);
  });

  it("keeps clear of the letters Claude Code takes for itself", () => {
    const taken = ["a", "b", "d", "h", "m", "o", "p", "r", "x", "y"];
    for (const name of names) expect(taken).not.toContain(CHORDS[name]);
  });

  it("holds the seven chords of the plan", () => {
    expect(CHORDS).toEqual({
      answer: "q",
      docfix: "v",
      linear: "l",
      notes: "n",
      open: "f",
      git: "g",
      images: "i",
    });
  });
});
