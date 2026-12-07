// The Notes tab in Herdr lists and reads a repository's store the way `/notes` does, so it runs the
// notes plugin's own steps instead of a second copy of them: `apps/notes/src/lib` holds the store's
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
const out = join(app, "src", "mods", "notes");

/** oxfmt is the repo's formatter (`lib/tools/lint`), the same one `pnpm fmt` runs. */
const oxfmt = join(root, "lib", "tools", "lint", "node_modules", ".bin", "oxfmt");
const config = join(root, ".oxfmtrc.json");

/** The sources, in the order they read: a file the mod ships as, and where it comes from. */
const SOURCES = [
  ["apps/notes/src/lib/clean.ts", "clean.js"],
  ["apps/notes/src/lib/shelf.ts", "shelf.js"],
  ["apps/notes/src/lib/walk.ts", "walk.js"],
  ["apps/notes/src/lib/store.ts", "store.js"],
  ["apps/notes/src/lib/hand.ts", "hand.js"],
  ["lib/shared/launch/src/apps.ts", "launch.js"],
  ["lib/shared/launch/src/load.ts", "launch-load.js"],
  ["apps/notes/src/lib/gather.ts", "gather.js"],
];

const banner = (from) =>
  `// Generated from ${from} by apps/herdr-ui/scripts/notes-core.js, with its types stripped:\n` +
  `// that file is the one copy of this logic, and the specs fail when this is out of date.\n` +
  `// Run \`pnpm turbo run notes-core --filter=@nickolaj-jepsen/herdr-ui\`; don't edit this.\n`;

const shipped = new Map(SOURCES);
const LAUNCH = "@agents/launch/";

/** The source an import in `from` names: beside it, or in the launcher's package. */
const named = (from, specifier) =>
  specifier.startsWith(LAUNCH)
    ? `lib/shared/launch/src/${specifier.slice(LAUNCH.length)}`
    : join(dirname(from), specifier);

/**
 * Each import of a source, as the file that source ships as beside the mod. One that names a
 * file the mod does not ship fails here, instead of in Herdr when the mod loads.
 */
const specifiers = (from, code) =>
  code.replace(
    /(from\s+")((?:\.{1,2}\/|@agents\/launch\/)[^"]*\.ts)(")/g,
    (_, open, specifier, close) => {
      const as = shipped.get(named(from, specifier));
      if (!as) throw new Error(`${from} imports ${specifier}, which is not one of SOURCES.`);
      return `${open}./${as}${close}`;
    },
  );

/** Every file the mod ships, as it is written: its name, where it comes from and its text. */
export function plan() {
  return SOURCES.map(([from, as]) => ({
    as,
    from,
    text:
      banner(from) +
      specifiers(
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

/** Writes every file into the mod, answering what it wrote. */
export function generate() {
  const files = formatted(plan());
  for (const file of files) writeFileSync(join(out, file.as), file.text);
  return files.map((file) => join(out, file.as));
}

/** The files that are not what the sources say they should be; nothing when they all are. */
export function stale() {
  return formatted(plan())
    .filter((file) => {
      try {
        return readFileSync(join(out, file.as), "utf8") !== file.text;
      } catch {
        return true;
      }
    })
    .map((file) => join(out, file.as));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // `stripTypeScriptTypes` is experimental and says so; what it does here — drop type annotations
  // and nothing else — is what this needs of it, and the banner says so in every file it writes.
  process.removeAllListeners("warning");
  const check = process.argv.includes("--check");
  const files = check ? stale() : generate();
  if (check && files.length) {
    console.error(
      `The mod's notes core is out of date (${files.map((file) => relative(app, file)).join(", ")}).\n` +
        "Run `pnpm turbo run notes-core --filter=@nickolaj-jepsen/herdr-ui`.",
    );
    process.exit(1);
  }
  if (!check) console.log(`Wrote ${files.length} files into ${relative(root, out)}.`);
}
