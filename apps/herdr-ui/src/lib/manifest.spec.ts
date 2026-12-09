import { describe, expect, test } from "vitest";
import { layoutMods, manifest, runtimeMod, type ModJson } from "./manifest.ts";

const layout = {
  id: "root",
  type: "column",
  children: [
    { id: "top", content: { mod: "tabs" } },
    {
      type: "row",
      children: [
        { content: { mod: "side" } },
        {
          stack: [
            { content: { mod: "queue", props: { feed: true } } },
            { content: { mod: "queue" } },
          ],
        },
        { content: { mod: "files" } },
      ],
    },
  ],
};

const mods = (entries: Record<string, ModJson>) => new Map(Object.entries(entries));

describe("runtimeMod", () => {
  test("hands Herdr its own keys, and keeps `requires` back", () => {
    expect(runtimeMod({ place: "none", title: "Queue", requires: { programs: ["gh"] } })).toEqual({
      place: "none",
      title: "Queue",
    });
    expect(runtimeMod({ place: "none" })).toEqual({ place: "none" });
  });
});

describe("layoutMods", () => {
  test("finds every mod a layout places, once, wherever it sits in the tree", () => {
    expect(layoutMods(layout)).toEqual(["files", "queue", "side", "tabs"]);
    expect(layoutMods({ id: "root" })).toEqual([]);
  });
});

describe("manifest", () => {
  test("lists what each mod requires, and which named mods are Herdr's own", () => {
    const result = manifest({
      version: "1.2.3",
      herdr: "0.1.20",
      mods: mods({
        tabs: { place: "none", requires: { mods: ["picker", "menu"] } },
        side: { place: "none", requires: { programs: ["git", "gh", "git"], mods: ["queue"] } },
        queue: { place: "none" },
      }),
      layouts: new Map([["nested", layout]]),
    });
    expect(result).toEqual({
      version: "1.2.3",
      herdr: "0.1.20",
      mods: {
        queue: { programs: [], mods: [] },
        side: { programs: ["gh", "git"], mods: ["queue"] },
        tabs: { programs: [], mods: ["menu", "picker"] },
      },
      layouts: { nested: { mods: ["files", "queue", "side", "tabs"] } },
      // `queue` is in the artifact; the layout's `files` and the tab strip's two are not.
      shipped: ["files", "menu", "picker"],
    });
  });

  test("names no Herdr version when the app names none", () => {
    expect(manifest({ version: "1.0.0", mods: mods({}), layouts: new Map() })).toEqual({
      version: "1.0.0",
      mods: {},
      layouts: {},
      shipped: [],
    });
  });

  test("fails the build on a `requires` that is not lists of plain names", () => {
    const of = (requires: unknown) => () =>
      manifest({
        version: "1.0.0",
        mods: mods({ side: { place: "none", requires } as ModJson }),
        layouts: new Map(),
      });
    expect(of(["git"])).toThrow("mods/side/mod.json: requires is an object");
    expect(of({ programs: "git" })).toThrow("requires.programs is a list of plain names");
    expect(of({ programs: ["git status"] })).toThrow("requires.programs is a list of plain names");
    expect(of({ mods: ["../other"] })).toThrow("requires.mods is a list of plain names");
    expect(of({ files: ["~/.config/x"] })).toThrow("requires has no files");
  });
});
