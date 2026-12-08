import { describe, expect, it } from "vitest";
import { CHORDS, chordKey, isChord, type ChordName } from "./chords.ts";

const names = Object.keys(CHORDS) as ChordName[];

describe("chords", () => {
  it("gives no two mods the same key", () => {
    const keys = names.map(chordKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("ends every chord in one lowercase letter, which the engine reads as one key", () => {
    for (const name of names) expect(chordKey(name)).toMatch(/^ctrl\+x [a-z]$/);
  });

  it("matches the chord of its own mod alone", () => {
    for (const name of names)
      for (const other of names)
        expect(isChord({ key: chordKey(other) }, name)).toBe(other === name);
    expect(isChord({ key: "n" }, "notes")).toBe(false);
    expect(isChord({ key: "ctrl+x" }, "notes")).toBe(false);
  });

  it("holds the seven chords of the plan", () => {
    expect(CHORDS).toEqual({
      answer: "q",
      docfix: "d",
      linear: "l",
      notes: "n",
      open: "o",
      git: "g",
      images: "i",
    });
  });
});
