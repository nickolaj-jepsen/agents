// The Notes tab in Herdr lists and reads a repository's store the way `/notes` does, so it runs the
// notes plugin's own steps instead of a second copy of them: `plugins/notes/src/lib` holds the store's
// shell script with its safeguards, the walk over a store, what a store means as a shelf, and the
// hand-off to an app. A Herdr mod loads plain JavaScript and only files that ship beside it, so
// that code is written into `src/mods/notes/` here with its types stripped. Nothing else changes:
// an import that names another of these sources is pointed at the `.js` that one ships as.
//
// `notes-core.spec.ts` runs this in `--check` mode, so an edit to the plugin's lib that is not
// carried over fails the package's specs.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The app (`apps/herdr-ui`), the checkout, and the folder the mod's generated files ship in. */
const app = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(dirname(app));
const mods = join(app, "src", "mods");

/** oxfmt is the repo's formatter (`tools/lint`), the same one `pnpm fmt` runs. */
const oxfmt = join(root, "tools", "lint", "node_modules", ".bin", "oxfmt");
const config = join(root, ".oxfmtrc.json");

/** The sources, in the order they read: where a file comes from, and what the mod ships it as. */
const NOTES = [
  ["packages/runtime/notes/src/clean.ts", "clean.js"],
  ["packages/runtime/notes/src/shelf.ts", "shelf.js"],
  ["packages/runtime/notes/src/walk.ts", "walk.js"],
  ["packages/runtime/notes/src/store.ts", "store.js"],
  ["packages/runtime/notes/src/hand.ts", "hand.js"],
  ["packages/runtime/launch/src/apps.ts", "launch.js"],
  ["packages/runtime/launch/src/load.ts", "launch-load.js"],
  ["packages/runtime/notes/src/gather.ts", "gather.js"],
];

/** `open-in` opens a file link in the app the table picks, so it carries the same two files. */
const OPEN_IN = [
  ["packages/runtime/launch/src/apps.ts", "launch.js"],
  ["packages/runtime/launch/src/load.ts", "launch-load.js"],
];

/** Each mod that carries generated files: its folder under `src/mods/` and its sources. */
const MODS = { notes: NOTES, "open-in": OPEN_IN };

const banner = (from) =>
  `// Generated from ${from} by apps/herdr-ui/scripts/notes-core.js, with its types stripped:\n` +
  `// that file is the one copy of this logic, and the specs fail when this is out of date.\n` +
  `// Run \`pnpm turbo run notes-core --filter=@nickolaj-jepsen/herdr-ui\`; don't edit this.\n`;

const LAUNCH = "@agents/launch/";

/** The source an import in `from` names: beside it, or in the launcher's package. */
const named = (from, specifier) =>
  specifier.startsWith(LAUNCH)
    ? `packages/runtime/launch/src/${specifier.slice(LAUNCH.length)}`
    : join(dirname(from), specifier);

/**
 * Each import of a source, as the file that source ships as beside the mod. One that names a
 * file the mod does not ship fails here, instead of in Herdr when the mod loads.
 */
const specifiers = (shipped, from, code) =>
  code.replace(
    /(from\s+")((?:\.{1,2}\/|@agents\/launch\/)[^"]*\.ts)(")/g,
    (_, open, specifier, close) => {
      const as = shipped.get(named(from, specifier));
      if (!as) throw new Error(`${from} imports ${specifier}, which that mod does not ship.`);
      return `${open}./${as}${close}`;
    },
  );

/** Every file the mod ships, as it is written: its name, where it comes from and its text. */
export function plan(mod) {
  const sources = MODS[mod];
  const shipped = new Map(sources);
  return sources.map(([from, as]) => ({
    as,
    from,
    text:
      banner(from) +
      specifiers(
        shipped,
        from,
        stripTypeScriptTypes(readFileSync(join(root, from), "utf8"), { mode: "strip" }),
      ),
  }));
}

/**
 * The planned files as oxfmt writes them. The formatter decides what the committed bytes are, so
 * they run over a scratch folder with the repo's own config, and `pnpm fmt` has nothing to change.
 */
function formatted(files) {
  const scratch = mkdtempSync(join(tmpdir(), "notes-core-"));
  try {
    for (const file of files) writeFileSync(join(scratch, file.as), file.text);
    execFileSync(oxfmt, ["-c", config, "--write", scratch], { stdio: "pipe", cwd: root });
    return files.map((file) => ({ ...file, text: readFileSync(join(scratch, file.as), "utf8") }));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Writes every file into the mods, answering what it wrote. */
export function generate() {
  return Object.keys(MODS).flatMap((mod) => {
    const files = formatted(plan(mod));
    for (const file of files) writeFileSync(join(mods, mod, file.as), file.text);
    return files.map((file) => join(mods, mod, file.as));
  });
}

/**
 * The files of a mod (every mod, when none is named) that are not what the sources say they
 * should be; nothing when they all are.
 */
export function stale(mod) {
  return (mod ? [mod] : Object.keys(MODS)).flatMap((name) =>
    formatted(plan(name))
      .filter((file) => {
        try {
          return readFileSync(join(mods, name, file.as), "utf8") !== file.text;
        } catch {
          return true;
        }
      })
      .map((file) => join(mods, name, file.as)),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // `stripTypeScriptTypes` is experimental and says so; what it does here — drop type annotations
  // and nothing else — is what this needs of it, and the banner says so in every file it writes.
  process.removeAllListeners("warning");
  const check = process.argv.includes("--check");
  const files = check ? stale() : generate();
  if (check && files.length) {
    console.error(
      `A mod's generated files are out of date (${files.map((file) => relative(app, file)).join(", ")}).\n` +
        "Run `pnpm turbo run notes-core --filter=@nickolaj-jepsen/herdr-ui`.",
    );
    process.exit(1);
  }
  if (!check) console.log(`Wrote ${files.length} files into ${relative(root, mods)}.`);
}
