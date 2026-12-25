/**
 * `node build.ts <app> [--watch]`: bundles one plugin (`plugins/<name>`) or the catalogue's package into
 * its gitignored `dist/`, in the shape Claude Code and pi load:
 *
 *   dist/.claude-plugin/plugin.json   the package.json's `claude` field plus its `version` (`types` points at ./types.d.ts)
 *                                     and the pinned Claude Code as its lowest `engines` (engine.ts)
 *   dist/hooks/hooks.json             the module (`../register.js`) and any settings-style `claude.hooks`
 *   dist/register.js                  `src/claude.tsx`, with the kit and `src/lib` bundled in
 *   dist/claude.test.ts               `src/claude.test.tsx`, which `claude plugin test` runs
 *   dist/types.d.ts                   the mod's state contract (`src/claude/types.d.ts`), with the types it
 *                                     imports from the plugin's own files written in (contract.ts)
 *   dist/<name>.js                    each `Client` surface module, bundled alone: the kit's (`kit-lines`, `kit-ruler`) and `src/claude/<name>.client.tsx`
 *   dist/pi/index.ts, dist/package.json   `src/pi.ts`, and the manifest pi reads it from
 *   dist/pi/<name>.program.mjs        each `src/pi/<name>.program.{ts,mjs}`, bundled alone: a script the extension starts with node
 *   dist/README.md
 *   dist/CHANGELOG.md                 the released versions of the app's changelog, which pi shows
 *
 * Everything the mod engine reads is bundled, because a mod cannot import outside its folder. Two
 * things about that, both of which `claude plugin validate --strict` reports:
 *
 * - The engine's "function handed `$` is assigned to elsewhere" check is not scope-aware, and a bundle
 *   is one scope: a top-level function that takes `$` (`open($)`, `ask($)`) collides with any
 *   `let open = ...` anywhere else in the bundle, a kit's included. Rename the function in source
 *   (`openForm`, `askAbout`).
 * - `dist/.claude-plugin/types/` (the API types the engine lays when it loads a mod) and the
 *   `tsconfig.json` beside it are the engine's, so a build never wipes them (`clean: false`).
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { build, type InlineConfig } from "tsdown";
import { contractOf, ContractError } from "./contract.ts";
import { shippedDocs } from "./docs.ts";
import { engines } from "./engine.ts";
import { undeclaredImports } from "./imports.ts";

type Pkg = {
  name: string;
  version?: string;
  description?: string;
  license?: string;
  keywords?: string[];
  agentTools?: unknown;
  peerDependencies?: Record<string, string>;
  claude?: Record<string, unknown> & { types?: string; hooks?: Record<string, unknown> };
  pi?: { extensions?: string[] };
  agy?: {
    name?: string;
    hooks?: Record<string, unknown>;
    mcpServers?: Record<string, unknown>;
    rules?: string[];
    skills?: string[];
  };
};

const args = process.argv.slice(2);
const watch = args.includes("--watch");
const dir = resolve(args.find((a) => !a.startsWith("-")) ?? process.cwd());
const dist = join(dir, "dist");
const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
const first = (...files: string[]) => files.map((f) => join(dir, f)).find((f) => existsSync(f));

const mod = first("src/claude.tsx", "src/claude.ts");
const test = first("src/claude.test.tsx", "src/claude.test.ts");
const pi = first("src/pi.ts");

/** Writes a file unless it already holds the text: a running session reloads a mod on any write. */
function put(file: string, text: string | Buffer) {
  if (existsSync(file) && readFileSync(file).equals(Buffer.from(text))) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const typesFile = mod && pkg.claude?.types && join(dir, pkg.claude.types);
/** `dist/types.d.ts`, made once a build (`contractOf`); a mod without a types file has none. */
let contract: string | undefined;

/** Makes the contract again; a refused one fails a build, and in watch mode says why and waits. */
async function makeContract() {
  if (!typesFile || !existsSync(typesFile)) return;
  try {
    contract = await contractOf(dir, pkg.claude!.types!);
  } catch (error) {
    if (!(error instanceof ContractError))
      // A lib file that is not there, or tsdown failing: say which file's contract it was.
      throw new Error(`${pkg.claude!.types}: the contract could not be built: ${String(error)}`, {
        cause: error,
      });
    console.error(`build: ${error.message}`);
    if (!watch) process.exit(1);
  }
}

/** The manifests, the types file and the README: what a build writes besides the bundles. */
function writeMetadata() {
  const json = (o: unknown) => JSON.stringify(o, null, 2) + "\n";
  if (mod && pkg.claude) {
    const { types: _types, hooks, ...manifest } = pkg.claude;
    if (contract !== undefined) {
      put(join(dist, "types.d.ts"), contract);
      (manifest as Record<string, unknown>).types = "./types.d.ts";
    }
    // The package.json version is the plugin's only one: the `claude` object carries none. The
    // description and the licence are the package's too.
    put(
      join(dist, ".claude-plugin/plugin.json"),
      json({
        ...manifest,
        // A package that is no plugin (the kit's catalogue) may state it in `claude` alone.
        ...(pkg.description ? { description: pkg.description } : {}),
        version: pkg.version,
        ...(pkg.license ? { license: pkg.license } : {}),
        engines,
      }),
    );
    put(join(dist, "hooks/hooks.json"), json({ ...hooks, modules: ["../register.js"] }));
  }
  if (pi) {
    put(
      join(dist, "package.json"),
      json({
        name: pkg.name,
        version: pkg.version,
        description: pkg.description,
        license: pkg.license,
        keywords: pkg.keywords,
        type: "module",
        pi: { extensions: ["./pi/index.ts"] },
        ...(pkg.agentTools ? { agentTools: pkg.agentTools } : {}),
        ...(pkg.peerDependencies ? { peerDependencies: pkg.peerDependencies } : {}),
      }),
    );
  }
  if (pkg.agy) {
    const agyDist = join(dist, "agy");
    mkdirSync(agyDist, { recursive: true });
    put(
      join(agyDist, "plugin.json"),
      json({
        name: pkg.agy.name ?? basename(dir),
        version: pkg.version,
        ...(pkg.description ? { description: pkg.description } : {}),
        ...(pkg.license ? { license: pkg.license } : {}),
      }),
    );
    if (pkg.agy.hooks) put(join(agyDist, "hooks.json"), json(pkg.agy.hooks));
    if (pkg.agy.mcpServers)
      put(join(agyDist, "mcp_config.json"), json({ mcpServers: pkg.agy.mcpServers }));
    for (const rule of pkg.agy.rules ?? []) {
      const from = join(dir, rule);
      put(join(agyDist, "rules", basename(rule)), readFileSync(from));
    }
    for (const skillDir of pkg.agy.skills ?? []) {
      const from = join(dir, skillDir);
      const to = join(agyDist, "skills", basename(skillDir));
      rmSync(to, { recursive: true, force: true });
      mkdirSync(dirname(to), { recursive: true });
      cpSync(from, to, { recursive: true });
    }
  }
  for (const [path, text] of shippedDocs(dir)) put(join(dist, path), text);
}

/** Empties `dist/` of what a build writes, keeping what the engine lays there. */
function prune() {
  if (!existsSync(dist)) return;
  for (const entry of readdirSync(dist)) {
    if (entry === "tsconfig.json") continue;
    if (entry === ".claude-plugin") {
      for (const inner of readdirSync(join(dist, entry)))
        if (inner !== "types") rmSync(join(dist, entry, inner), { recursive: true, force: true });
      continue;
    }
    rmSync(join(dist, entry), { recursive: true, force: true });
  }
}

const common = {
  config: false,
  cwd: dir,
  outDir: dist,
  format: "esm",
  minify: false,
  dts: false,
  clean: false,
  tsconfig: false,
  // `.ts` for two files that are bundled JavaScript all the same: the test bundle (`claude plugin test`
  // skips `*.test.js`), and pi's extension. pi loads a `.js` extension natively, so a package it
  // supplies (pi-tui) is another copy than its own and an `instanceof` of ours fails; a `.ts` one goes
  // through its loader, whose aliases give it the host's copy.
  outputOptions: {
    entryFileNames: (c: { name: string }) =>
      c.name.endsWith(".test") || c.name === "pi/index" ? "[name].ts" : "[name].js",
  },
  hooks: { "build:done": writeMetadata },
  watch,
} satisfies InlineConfig;

const configs: InlineConfig[] = [];
if (mod)
  configs.push({
    ...common,
    name: "claude",
    // A rebuild in watch mode may follow an edit to a type the contract imports.
    hooks: {
      "build:done": async () => {
        if (watch) await makeContract();
        writeMetadata();
      },
    },
    platform: "neutral",
    entry: { register: mod, ...(test ? { "claude.test": test } : {}) },
    // The mod engine supplies `claude-code`, and `claude-code/testing` to a test.
    deps: { neverBundle: [/^claude-code(\/.*)?$/] },
    // Its elements are made with `h` and `Fragment`, which the engine supplies as globals.
    inputOptions: {
      transform: { jsx: { runtime: "classic", pragma: "h", pragmaFrag: "Fragment" } },
    },
  });
// A `Client`'s surface module is loaded on its own, by the path its `module` names beside the
// hooks module: each is one bundle with nothing shared, at `dist/<name>.js`. The kit's are named
// `kit-<name>` (`besideCell` draws `./kit-lines.js`, `ruler` `./kit-ruler.js`); a mod's own are `src/claude/<name>.client.tsx`.
if (mod) {
  const own = join(dir, "src/claude");
  const clients: Record<string, string> = {
    "kit-lines": resolve(import.meta.dirname, "../../packages/ui/core/src/paint/lines.client.tsx"),
    "kit-ruler": resolve(import.meta.dirname, "../../packages/ui/core/src/paint/ruler.client.tsx"),
    ...Object.fromEntries(
      (existsSync(own) ? readdirSync(own) : [])
        .filter((f) => f.endsWith(".client.tsx"))
        .map((f) => [f.replace(/\.client\.tsx$/, ""), join(own, f)]),
    ),
  };
  for (const [name, file] of Object.entries(clients))
    configs.push({
      ...common,
      name: `client:${name}`,
      platform: "neutral",
      entry: { [name]: file },
      deps: { neverBundle: [/^claude-code(\/.*)?$/] },
      inputOptions: {
        transform: { jsx: { runtime: "classic", pragma: "h", pragmaFrag: "Fragment" } },
      },
    });
}
if (pi)
  configs.push({
    ...common,
    name: "pi",
    platform: "node",
    entry: { "pi/index": pi },
    // pi supplies its own packages and TypeBox to an extension (`getAliases` in its extension loader),
    // so they are never bundled, whatever the package lists as peers: the kit's painter imports pi's.
    // It asks for them to be declared all the same, which the end of this file holds a plugin to.
    deps: {
      neverBundle: [
        /^@earendil-works\/pi-(ai|agent-core|coding-agent|tui)(\/.*)?$/,
        /^typebox(\/.*)?$/,
        ...Object.keys(pkg.peerDependencies ?? {}).map(
          (n) => new RegExp(`^${n.replace(/[/.]/g, "\\$&")}(/.*)?$`),
        ),
      ],
    },
  });
// A pi half's programs: a script the extension starts as a process of its own (`node <path>`),
// found by its path beside the extension's bundle. Each is one bundle with nothing shared, at
// `dist/pi/<name>.program.mjs`: node runs it, so nothing of pi's is supplied to it.
if (pi) {
  const own = join(dir, "src/pi");
  for (const file of existsSync(own) ? readdirSync(own) : []) {
    const name = /^(.+\.program)\.(ts|mjs)$/.exec(file)?.[1];
    if (!name) continue;
    configs.push({
      ...common,
      name: `program:${name}`,
      platform: "node",
      entry: { [`pi/${name}`]: join(own, file) },
      outputOptions: { entryFileNames: "[name].mjs" },
    });
  }
}
if (pkg.agy) {
  const own = join(dir, "src/agy");
  for (const file of existsSync(own) ? readdirSync(own) : []) {
    if (!file.endsWith(".ts") || /\.(spec|test)\.ts$/.test(file)) continue;
    const name = file.slice(0, -3);
    configs.push({
      ...common,
      name: `agy:${name}`,
      platform: "node",
      entry: { [`agy/${name}`]: join(own, file) },
      outputOptions: { entryFileNames: "[name].mjs" },
      inputOptions: {
        transform: {
          define: { __PLUGIN_VERSION__: JSON.stringify(pkg.version ?? "0.0.0") },
        },
      },
    });
  }
}
if (configs.length === 0 && !pkg.agy) {
  console.error(`build: ${dir} has no src/claude.ts(x), src/pi.ts or agy manifest`);
  process.exit(1);
}

if (!watch) prune();
await makeContract();
if (configs.length === 0) writeMetadata();
else await Promise.all(configs.map((c) => build(c)));

if (pi && !watch) {
  const out = join(dist, "pi");
  const code = readdirSync(out).map((file) => readFileSync(join(out, file), "utf8"));
  const undeclared = undeclaredImports(code.join("\n"), pkg.peerDependencies);
  if (undeclared.length > 0) {
    console.error(
      `build: ${pkg.name} imports ${undeclared.join(", ")}: add to its package.json's peerDependencies, as "*"`,
    );
    process.exit(1);
  }
}
