import { describe, expect, it } from "vitest";
import { createShots, keepShots, shotOf, type Shot } from "./sheet.ts";

const shot = (key: string, png?: string): Shot => ({
  key,
  size: null,
  alt: key,
  ...(png === undefined ? {} : { source: { png } }),
});

describe("keepShots", () => {
  it("lets the oldest fall out past the picture bound", () => {
    let list: Shot[] = [];
    for (const k of ["a", "b", "c", "d"]) list = keepShots(list, shot(k), 3);
    expect(list.map((s) => s.key)).toEqual(["b", "c", "d"]);
  });

  it("replaces a picture seen again where it stands", () => {
    let list = [shot("a"), shot("b")];
    list = keepShots(list, { ...shot("a"), alt: "again" }, 3);
    expect(list.map((s) => s.alt)).toEqual(["again", "b"]);
  });

  it("holds inline bytes to the byte bound, oldest first, and keeps the newest alone", () => {
    const png = "A".repeat(400); // 300 bytes
    let list: Shot[] = [];
    for (const k of ["a", "b", "c"]) list = keepShots(list, shot(k, png), 12, 700);
    expect(list.map((s) => s.key)).toEqual(["b", "c"]);
    expect(keepShots(list, shot("big", "A".repeat(4000)), 12, 700).map((s) => s.key)).toEqual([
      "big",
    ]);
  });

  it("keeps only a picture's own fields", () => {
    const kept = shotOf({ ...shot("a"), linkLabel: "x", extra: 1 } as Shot);
    expect(Object.keys(kept).sort()).toEqual(["alt", "key", "size"]);
  });
});

describe("keepShots with stored byte counts", () => {
  it("sums the bytes stored in each shot, not the pictures again", () => {
    const stored = (key: string, bytes: number): Shot => ({
      ...shot(key, "A".repeat(4)),
      bytes,
    });
    let list: Shot[] = [];
    for (const k of ["a", "b", "c"]) list = keepShots(list, stored(k, 300), 12, 700);
    expect(list.map((s) => s.key)).toEqual(["b", "c"]);
  });

  it("makes a shot's count once, in shotOf", () => {
    expect(shotOf(shot("a", "A".repeat(400))).bytes).toBe(300);
    expect(shotOf(shot("a")).bytes).toBeUndefined();
  });
});

describe("createShots", () => {
  it("keeps the newest in the order first seen, however often a picture is drawn again", () => {
    const shots = createShots(3);
    for (const k of ["a", "b", "c", "b", "a", "d"]) shots.add(shot(k));
    expect(shots.all().map((s) => s.key)).toEqual(["b", "c", "d"]);
  });

  it("does not bring back a picture that fell out when its row is drawn again", () => {
    const shots = createShots(3);
    for (const k of ["a", "b", "c", "d", "e"]) shots.add(shot(k));
    // Scrolling back to the first Read draws `a` again: it is not the newest, and `c` stays.
    shots.add(shot("a"));
    shots.add(shot("b"));
    expect(shots.all().map((s) => s.key)).toEqual(["c", "d", "e"]);
    shots.add(shot("f"));
    expect(shots.all().map((s) => s.key)).toEqual(["d", "e", "f"]);
  });

  it("leaves out a skipped picture when its row is drawn later, and keeps one already there", () => {
    const shots = createShots(3);
    shots.skip("a");
    for (const k of ["b", "c", "a"]) shots.add(shot(k));
    shots.skip("b");
    expect(shots.all().map((s) => s.key)).toEqual(["b", "c"]);
  });

  it("replaces a kept picture where it stands, and leaves out one the byte bound let go", () => {
    const png = "A".repeat(400); // 300 bytes
    const shots = createShots(12, 700);
    for (const k of ["a", "b", "c"]) shots.add(shot(k, png));
    shots.add({ ...shot("b", png), alt: "again" });
    shots.add(shot("a", png));
    expect(shots.all().map((s) => s.alt)).toEqual(["again", "c"]);
  });
});
