// The folder Herdr loads, as `scripts/build.ts` writes it and `nix/herdr-ui.nix` publishes it:
// `dist/mods/` and `dist/layouts/`, with the deployer's manifest beside them and nothing else. A
// file that is not runtime UI (a spec, a helper's source, a generated `gpui-kit.d.ts` or
// `jsconfig.json`, a README) must not be there, or it would ride along into a NixOS generation.
// The `test` task builds first (turbo.json), so this reads the build of these sources.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const app = fileURLToPath(new URL("../..", import.meta.url));
const src = join(app, "src");
const dist = join(app, "dist");

/** What Herdr hands a mod, and so what a bundle may still import. */
const SUPPLIED = ["herdr", "gpui-kit", "gpui-base", "fs/promises"];

function files(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name), base) : [relative(base, join(dir, e.name))],
  );
}

/** Every file the artifact holds, relative to its root, sorted. */
const runtime = (): string[] => files(dist).sort();

test("the package declares the Herdr UI artifact, which is what publishes it", () => {
  // `agents update herdr-ui` finds this app by this field alone (`herdr: {ui: true}`), with no
  // flag to pass, and builds `packages.<system>.herdr-ui` from it. An app with neither this nor
  // a claude or pi half is no plugin and nothing to publish (see apps/agents-updates/README.md).
  const pkg = JSON.parse(readFileSync(join(app, "package.json"), "utf8")) as {
    herdr?: { ui?: boolean; minVersion?: string };
    claude?: unknown;
    pi?: unknown;
  };
  expect(pkg.herdr?.ui).toBe(true);
  expect(pkg.herdr?.minVersion).toMatch(/^\d+\.\d+\.\d+$/);
  // It stays no plugin: those fields are what the bundler and the marketplace look for.
  expect(pkg.claude).toBeUndefined();
  expect(pkg.pi).toBeUndefined();
});

test("the artifact is the mods and the layout, and the files Herdr needs to load them", () => {
  expect(runtime()).toEqual([
    "herdr-ui.json",
    "layouts/nested.json",
    "mods/nested-answer/main.js",
    "mods/nested-answer/mod.json",
    "mods/nested-header/main.js",
    "mods/nested-header/mod.json",
    "mods/nested-pane/main.js",
    "mods/nested-pane/mod.json",
    "mods/nested-spaces/main.js",
    "mods/nested-spaces/mod.json",
    "mods/nested-spaces/open.svg",
    "mods/nested-spaces/server-plus.svg",
    "mods/nested-spaces/tree.svg",
    "mods/new-space/main.js",
    "mods/new-space/mod.json",
    "mods/notes/html.svg",
    "mods/notes/main.js",
    "mods/notes/mod.json",
    "mods/notes/note.svg",
    "mods/notes/type-fix.svg",
    "mods/notes/type-idea.svg",
    "mods/notes/type-note.svg",
    "mods/notes/type-plan.svg",
    "mods/notes/type-report.svg",
    "mods/open-from/main.js",
    "mods/open-from/mod.json",
    // The one mod with two entries: the overlay, and the terminal link handler Herdr loads apart.
    "mods/open-in/link.js",
    "mods/open-in/main.js",
    "mods/open-in/mod.json",
    "mods/open-in/windows.js",
    "mods/repo-agent-menu/main.js",
    "mods/repo-agent-menu/mod.json",
    "mods/workqueue/inbox.svg",
    "mods/workqueue/main.js",
    "mods/workqueue/message.svg",
    "mods/workqueue/mod.json",
  ]);
});

test("every source mod and layout is built, and nothing else is", () => {
  const built = (top: string) => readdirSync(join(dist, top)).sort();
  expect(built("mods")).toEqual(readdirSync(join(src, "mods")).sort());
  expect(built("layouts")).toEqual(readdirSync(join(src, "layouts")).sort());
  // The layout is copied, not rewritten: Herdr's layout editor and this file agree byte for byte.
  expect(readFileSync(join(dist, "layouts", "nested.json"))).toEqual(
    readFileSync(join(src, "layouts", "nested.json")),
  );
});

test("every mod is a manifest and an entry, and the layout is one JSON document", () => {
  for (const dir of readdirSync(join(dist, "mods"), { withFileTypes: true })) {
    expect(dir.isDirectory(), `${dir.name} is a folder`).toBe(true);
    const mod = JSON.parse(readFileSync(join(dist, "mods", dir.name, "mod.json"), "utf8")) as {
      place?: string;
      requires?: unknown;
    };
    // `place: none` is the mod drawn where the layout puts it: this UI is a whole window, not a panel.
    expect(mod.place, `${dir.name}/mod.json`).toBe("none");
    // What a mod requires is the deployer's to read, in `herdr-ui.json`: Herdr is handed its own keys.
    expect(mod.requires, `${dir.name}/mod.json`).toBeUndefined();
    expect(readFileSync(join(dist, "mods", dir.name, "main.js"), "utf8").length).toBeGreaterThan(0);
  }
  const layout = JSON.parse(readFileSync(join(dist, "layouts", "nested.json"), "utf8")) as {
    id?: string;
    type?: string;
  };
  expect(layout.id).toBe("root");
  expect(layout.type).toBe("column");
});

test("a bundle imports what Herdr supplies and the chunks beside it, and nothing else", () => {
  // A mod loads only files that ship beside it: a workspace package or the shared folder left
  // unbundled would fail in Herdr, when the mod loads, and not here.
  for (const file of runtime().filter((f) => f.endsWith(".js"))) {
    const code = readFileSync(join(dist, file), "utf8");
    const specifiers = [
      ...code.matchAll(/^(?:import|export)\s[^"']*?from\s+["']([^"']+)["']/gm),
      ...code.matchAll(/^import\s+["']([^"']+)["']/gm),
      ...code.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
    ].map((m) => m[1] as string);
    for (const specifier of specifiers) {
      if (specifier.startsWith("./"))
        expect(existsSync(join(dist, dirname(file), specifier)), `${file}: ${specifier}`).toBe(
          true,
        );
      else expect(SUPPLIED, `${file} imports ${specifier}`).toContain(specifier);
    }
  }
});

test("the manifest names every mod and layout the artifact holds", () => {
  const manifest = JSON.parse(readFileSync(join(dist, "herdr-ui.json"), "utf8")) as {
    version: string;
    herdr?: string;
    mods: Record<string, { programs: string[]; mods: string[] }>;
    layouts: Record<string, { mods: string[] }>;
    shipped: string[];
  };
  const pkg = JSON.parse(readFileSync(join(app, "package.json"), "utf8")) as {
    version: string;
    herdr: { minVersion: string };
  };
  expect(manifest.version).toBe(pkg.version);
  expect(manifest.herdr).toBe(pkg.herdr.minVersion);
  expect(Object.keys(manifest.mods)).toEqual(readdirSync(join(dist, "mods")).sort());
  expect(Object.keys(manifest.layouts)).toEqual(["nested"]);
  // What a layout or a mod names is in the artifact, or is one Herdr ships.
  const held = new Set(Object.keys(manifest.mods));
  const named = [
    ...Object.values(manifest.mods).flatMap((m) => m.mods),
    ...Object.values(manifest.layouts).flatMap((l) => l.mods),
  ];
  expect([...new Set(named.filter((name) => !held.has(name)))].sort()).toEqual(manifest.shipped);
  // Herdr's own mods, by name: a misspelt `requires.mods` would otherwise pass as one of them.
  expect(manifest.shipped).toEqual([
    "changes",
    "files",
    "machine-add",
    "menu",
    "new-menu",
    "picker",
  ]);
});

test("each mod says which commands it runs and which mods it opens", () => {
  const manifest = JSON.parse(readFileSync(join(dist, "herdr-ui.json"), "utf8")) as {
    mods: Record<string, { programs: string[]; mods: string[] }>;
  };
  // Every `exec("<name>", ...)` and `sh("<name>", ...)` a bundle makes with a literal name is a
  // command its mod requires, and the manifest names it. `sh` is every machine's, and the tools a
  // mod only tries (an editor, a browser) are named in the app table, not in code.
  const EVERYWHERE = new Set(["sh", "bash", "sleep"]);
  const TRIED = new Set(["smerge", "zeditor", "open"]);
  for (const [name, mod] of Object.entries(manifest.mods)) {
    const code = readdirSync(join(dist, "mods", name))
      .filter((file) => file.endsWith(".js"))
      .map((file) => readFileSync(join(dist, "mods", name, file), "utf8"))
      .join("\n");
    const run = [...code.matchAll(/\b(?:exec|sh)\(\s*"([a-z][a-z0-9-]*)"/g)].map((m) => m[1]!);
    const needed = [...new Set(run)].filter((c) => !EVERYWHERE.has(c) && !TRIED.has(c)).sort();
    expect(mod.programs, `${name} runs ${needed.join(", ")}`).toEqual(
      expect.arrayContaining(needed),
    );
  }
});
