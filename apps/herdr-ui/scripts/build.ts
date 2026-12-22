/**
 * `node scripts/build.ts [--watch]`: bundles Herdr's UI into the gitignored `dist/`, the folder
 * Herdr loads and `nix build .#herdr-ui` publishes:
 *
 *   dist/layouts/<name>.json      each layout, as it is
 *   dist/mods/<name>/main.js      the mod's view, with everything it imports bundled in
 *   dist/mods/<name>/link.js      its terminal link handler, when it has one
 *   dist/mods/<name>/mod.json     Herdr's own facts about the mod (`requires` left out)
 *   dist/mods/<name>/*.svg        its icons, as they are
 *   dist/herdr-ui.json            what the deployer reads: the Herdr version, and what each mod requires
 *
 * A mod loads plain JavaScript and only files beside it, which is why it is bundled: its source
 * may be TypeScript and may import the shared folder (`src/shared`) and the runtime packages
 * (`@agents/launch`, `@agents/notes`, `@agents/docfix`, `@agents/herdr`). What Herdr supplies
 * (`herdr`, `gpui-kit`, `gpui-base`, `fs/promises`) is never bundled. A mod with two entries shares one copy of what
 * both import, as a chunk beside them, so module state stays one.
 *
 * Nothing is minified: the deployed files are what an agent reads when a mod misbehaves. Each
 * bundle keeps its sources' names and doc comments, under a line that names the file each part
 * came from; line comments and the sources' own formatting are the bundler's to drop.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type InlineConfig } from "tsdown";
import { manifest, runtimeMod, type ModJson } from "../src/lib/manifest.ts";

const args = process.argv.slice(2);
const watch = args.includes("--watch");
const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(app, "src");
const dist = join(app, "dist");

/** A mod's entry points, by the name Herdr loads each under. */
const ENTRIES = ["main", "link"];
/** Source a bundle is made of, and what an editor or `herdr-app check` writes beside a mod. */
const CODE = new Set([".js", ".ts", ".mjs"]);
const EDITOR = new Set(["jsconfig.json", "gpui-kit.d.ts", "herdr.d.ts"]);

/** What Herdr hands a mod: resolved by the app, never bundled. */
const SUPPLIED = [/^herdr$/, /^gpui-kit$/, /^gpui-base$/, /^fs\/promises$/];

const dirs = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

/** Writes a file unless it already holds the bytes: Herdr reloads a mod on any write. */
function put(file: string, bytes: string | Buffer) {
  if (existsSync(file) && readFileSync(file).equals(Buffer.from(bytes))) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const read = <T>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;

const mods = dirs(join(src, "mods"));
const sources = new Map(
  mods.map((name) => [name, read<ModJson>(join(src, "mods", name, "mod.json"))]),
);
const layouts = readdirSync(join(src, "layouts")).filter((f) => f.endsWith(".json"));

/** What a build writes besides the bundles: the layouts, each mod's manifest and icons, and the artifact's manifest. */
function writeStatic() {
  for (const file of layouts)
    put(join(dist, "layouts", file), readFileSync(join(src, "layouts", file)));
  for (const name of mods) {
    const from = join(src, "mods", name);
    put(join(dist, "mods", name, "mod.json"), json(runtimeMod(sources.get(name)!)));
    for (const entry of readdirSync(from, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name === "mod.json") continue;
      if (CODE.has(extname(entry.name)) || EDITOR.has(entry.name)) continue;
      put(join(dist, "mods", name, entry.name), readFileSync(join(from, entry.name)));
    }
  }
  const pkg = read<{ version: string; herdr?: { minVersion?: string } }>(join(app, "package.json"));
  put(
    join(dist, "herdr-ui.json"),
    json(
      manifest({
        version: pkg.version,
        herdr: pkg.herdr?.minVersion,
        mods: sources,
        layouts: new Map(
          layouts.map((file) => [
            file.replace(/\.json$/, ""),
            read<unknown>(join(src, "layouts", file)),
          ]),
        ),
      }),
    ),
  );
}

const configs: InlineConfig[] = mods.map((name) => {
  const from = join(src, "mods", name);
  const entry = Object.fromEntries(
    ENTRIES.flatMap((id) => {
      const file = [`${id}.ts`, `${id}.js`].map((f) => join(from, f)).find((f) => existsSync(f));
      return file ? [[id, file]] : [];
    }),
  );
  if (!entry.main && !entry.link) throw new Error(`build: ${from} has no main or link entry`);
  return {
    config: false,
    name,
    cwd: app,
    outDir: join(dist, "mods", name),
    entry,
    format: "esm",
    platform: "neutral",
    minify: false,
    dts: false,
    clean: false,
    tsconfig: false,
    deps: { neverBundle: SUPPLIED },
    outputOptions: { entryFileNames: "[name].js", chunkFileNames: "[name].js" },
    watch,
  } satisfies InlineConfig;
});

if (!watch) rmSync(dist, { recursive: true, force: true });
writeStatic();
await Promise.all(configs.map((c) => build(c)));
