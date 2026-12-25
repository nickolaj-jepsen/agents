/**
 * The npm packages: `pnpm npm-package <plugin> [--out <folder>]`, and CI's `node npm.ts --missing`.
 *
 * A pi half is on npm as `@fireproofed/pi-<plugin>` (`npmName`), made from what `dist` holds of the
 * plugin and from nothing else, so npm has the released bytes at the released version:
 *
 *   package.json   dist's, under the npm name, with where it comes from and who may install it
 *   pi/            the extension
 *   README.md      dist's, with a title, the install command and what it needs in place of the
 *                  frontmatter, and without the sections headed by another host; its relative links
 *                  lead to the site and the repo
 *   CHANGELOG.md   dist's, which pi shows after an update; its links too
 *   LICENSE
 *
 * The Claude and Antigravity halves stay out: their hosts install from `dist`.
 *
 * `<plugin>` makes one package's folder, to look at. `--build <folder>` makes it from a build
 * (`plugins/<name>/dist`) to try before a release. A package's first version is published with
 * npm-owner.ts, since npm lets CI publish only to a package that exists.
 *
 * `--missing --out <folder> [--result <file>]` makes the folder of every plugin that is on npm
 * (`"npm": true` in its package.json) and whose version on `dist` npm does not have, and writes
 * them as `[{ name, version, folder }]`. It asks npm, not the push, so a publish that failed is made
 * again by the next run. A plugin it cannot make is named, and fails it once the others are written.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { parseArgs } from "node:util";
import { npmInstall, npmName, REPO_URL, SITE_URL } from "./content.ts";
import { buildFiles, DIST_BRANCH, LICENSE_FILE, type Ledger, treeAt } from "./dist.ts";
import { frontmatter } from "./frontmatter.ts";
import { fileAt, rootOf } from "./git.ts";
import { undeclaredImports } from "./imports.ts";
import { fetchState } from "./plan.ts";
import { readProducts } from "./products.ts";

/** Files by path. */
export type Files = Map<string, Buffer>;

export type NpmPackage = { name: string; version: string; files: Files };

/** Where a link in the repo file `from` leads for someone who reads it on npm. */
function absolute(target: string, from: string): string {
  if (/^[a-z][a-z+.-]*:|^#|^\/\//i.test(target)) return target;
  const [path = "", hash = ""] = target.split(/(?=#)/);
  const to = posix.normalize(posix.join(posix.dirname(from), path)).replace(/\/$/, "");
  const plugin = /^plugins\/([^/]+)(?:\/README\.md)?$/.exec(to)?.[1];
  if (plugin) return `${SITE_URL}/plugins/${plugin}/${hash}`;
  return `${REPO_URL}/${posix.extname(to) ? "blob" : "tree"}/main/${to}${hash}`;
}

/** A Markdown text of the repo file `from` with its relative links made absolute, code left alone. */
export function absoluteLinks(text: string, from: string): string {
  let fence: string | undefined;
  return text
    .split("\n")
    .map((line) => {
      const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]?.[0];
      if (mark) {
        if (!fence) fence = mark;
        else if (mark === fence) fence = undefined;
        return line;
      }
      if (fence) return line;
      return line
        .split(/(`[^`]*`)/)
        .map((part, i) =>
          i % 2 === 1
            ? part
            : part.replace(
                /(\]\(\s*<?)([^)\s>]+)/g,
                (_, open: string, target: string) => open + absolute(target, from),
              ),
        )
        .join("");
    })
    .join("\n");
}

const HOST = "(?:Claude Code|Claude Desktop|Desktop|VS Code|Antigravity)";
/** A heading that is a place other than pi and nothing else: `In Antigravity`, `VS Code and Desktop`. */
const ELSEWHERE = new RegExp(`^(?:In )?${HOST}(?:(?:,| and| or| in)+ ${HOST})*$`);

/** The id a heading gets on the plugin's page. */
const slug = (heading: string): string =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

/**
 * A README body without the sections headed by a host the package is not for, each with what is
 * under it. A link to a heading that went leads to `page`, which has it.
 */
export function piSections(body: string, page: string): string {
  const gone: string[] = [];
  let fence: string | undefined;
  let dropping = 0;
  const kept = body.split("\n").filter((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]?.[0];
    if (mark) fence = fence === undefined ? mark : fence === mark ? undefined : fence;
    const [, level, heading] = (!fence && /^(#{2,6}) (.+?)\s*$/.exec(line)) || [];
    if (level && heading) {
      if (dropping === 0 || level.length <= dropping)
        dropping = ELSEWHERE.test(heading) ? level.length : 0;
      if (dropping > 0) gone.push(slug(heading));
    }
    return dropping === 0;
  });
  return gone.reduce(
    (text, id) => text.replaceAll(`](#${id})`, `](${page}#${id})`),
    kept.join("\n"),
  );
}

/**
 * The README npm shows: the site puts the title, the one line and the needs around the body itself.
 * `others` names the hosts whose halves the plugin has besides pi's.
 */
function readme(plugin: string, description: string, text: string, others: string[]): string {
  const from = `plugins/${plugin}/README.md`;
  const { data, body } = frontmatter(from, text);
  const needs = ((data.requires ?? []) as string[]).map((need) => `- ${need}`);
  const page = `${SITE_URL}/plugins/${plugin}/`;
  return absoluteLinks(
    [
      `# pi-${plugin}`,
      description,
      `\`\`\`bash\n${npmInstall(plugin)}\n\`\`\``,
      others.length > 0
        ? `This package is the pi half. [Its page](${page}) shows it in use, and installs it in ${others.join(" and ")}.`
        : `See it in use on [its page](${page}).`,
      ...(needs.length > 0 ? [`It needs:\n\n${needs.join("\n")}`] : []),
      piSections(body, page).trimEnd(),
    ].join("\n\n") + "\n",
    from,
  );
}

/** The npm package of a plugin, from the files `dist` holds of it. */
export function npmPackage(plugin: string, held: Files): NpmPackage {
  const need = (path: string): string => {
    const file = held.get(path);
    if (!file) throw new Error(`${plugin}: no ${path} in its released files`);
    return file.toString("utf8");
  };
  if (!held.has("pi/index.ts")) throw new Error(`${plugin}: no pi half to publish`);
  const pkg = JSON.parse(need("package.json")) as {
    version: string;
    description: string;
    license?: string;
    keywords?: string[];
    agentTools?: unknown;
    peerDependencies?: Record<string, string>;
    pi: unknown;
  };
  const pi = [...held].filter(([path]) => path.startsWith("pi/"));

  const undeclared = undeclaredImports(
    pi.map(([, file]) => file.toString("utf8")).join("\n"),
    pkg.peerDependencies,
  );
  if (undeclared.length > 0)
    throw new Error(
      `${plugin} ${pkg.version}: imports ${undeclared.join(", ")} without a peerDependency; it needs a release that declares it`,
    );

  const name = npmName(plugin);
  const manifest = {
    name,
    version: pkg.version,
    description: pkg.description,
    keywords: pkg.keywords,
    license: pkg.license,
    homepage: `${SITE_URL}/plugins/${plugin}/`,
    // npm accepts CI's publish, and signs where it was built, only for the repository named here.
    repository: { type: "git", url: `git+${REPO_URL}.git`, directory: `plugins/${plugin}` },
    bugs: `${REPO_URL}/issues`,
    type: "module",
    pi: pkg.pi,
    agentTools: pkg.agentTools,
    peerDependencies: pkg.peerDependencies,
    // A scoped package is private to its org unless it says so.
    publishConfig: { access: "public" },
  };
  return {
    name,
    version: pkg.version,
    files: new Map([
      ["package.json", Buffer.from(JSON.stringify(manifest, null, 2) + "\n")],
      [
        "README.md",
        Buffer.from(
          readme(plugin, pkg.description, need("README.md"), [
            ...(held.has(".claude-plugin/plugin.json") ? ["Claude Code"] : []),
            ...(held.has("agy/plugin.json") ? ["Antigravity"] : []),
          ]),
        ),
      ],
      [
        "CHANGELOG.md",
        Buffer.from(absoluteLinks(need("CHANGELOG.md"), `plugins/${plugin}/CHANGELOG.md`)),
      ],
      [LICENSE_FILE, Buffer.from(need(LICENSE_FILE))],
      ...pi,
    ]),
  };
}

/** What a ref of `dist` holds of a plugin. */
export const releasedFiles = (root: string, ref: string, plugin: string): Files =>
  new Map(
    [...treeAt(root, ref, plugin).keys()].map((path) => [
      path,
      fileAt(root, ref, `${plugin}/${path}`),
    ]),
  );

/** A build's files, with the licence a release adds. */
const builtFiles = (root: string, dir: string): Files =>
  new Map([
    [LICENSE_FILE, readFileSync(join(root, LICENSE_FILE))],
    ...buildFiles(dir).map((path): [string, Buffer] => [path, readFileSync(join(dir, path))]),
  ]);

/** The plugins that are on npm: `"npm": true` in their package.json. */
export const npmPlugins = (root: string): string[] =>
  Object.entries(readProducts(root).plugins)
    .filter(([, facts]) => !facts.private)
    .map(([name]) => name)
    .filter((name) => {
      const file = join(root, `plugins/${name}/package.json`);
      return (JSON.parse(readFileSync(file, "utf8")) as { npm?: unknown }).npm === true;
    });

/** Where npm itself publishes and installs, when it is told another than the public one. */
const REGISTRY = (process.env.npm_config_registry ?? "https://registry.npmjs.org").replace(
  /\/$/,
  "",
);

/** What npm has of a package. */
export type Published = {
  versions: ReadonlySet<string>;
  /** Whether CI published one of them, so that npm trusts it for good: only CI's carry provenance. */
  byCi: boolean;
};

/** npm's own stand-in for a package whose first version waits for its second factor. */
const STAND_IN = "0.0.0-stage";

/** What npm has of a package, or undefined when it has no version of it. */
export async function npmHas(name: string): Promise<Published | undefined> {
  const response = await fetch(`${REGISTRY}/${name.replace("/", "%2f")}`, {
    headers: { accept: "application/vnd.npm.install-v1+json" },
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`npm answered ${response.status} for ${name}`);
  const { versions } = (await response.json()) as {
    versions: Record<string, { dist?: { attestations?: object } }>;
  };
  const have = Object.entries(versions).filter(([version]) => version !== STAND_IN);
  if (have.length === 0) return undefined;
  return {
    versions: new Set(have.map(([version]) => version)),
    byCi: have.some(([, { dist }]) => dist?.attestations !== undefined),
  };
}

/**
 * Whether npm serves all that an install of a version can ask for: both forms of the package's
 * index, and the file. After a publish each takes minutes, on its own; `pi install` asks for the
 * full form, which can come last.
 */
export async function served(name: string, version: string): Promise<boolean> {
  const index = `${REGISTRY}/${name.replace("/", "%2f")}`;
  for (const accept of ["application/json", "application/vnd.npm.install-v1+json"]) {
    const response = await fetch(index, { headers: { accept } });
    if (!response.ok) return false;
    const { versions } = (await response.json()) as { versions?: Record<string, unknown> };
    if (!versions?.[version]) return false;
  }
  const file = `${name.split("/")[1]}-${version}.tgz`;
  return (await fetch(`${REGISTRY}/${name}/-/${file}`, { method: "HEAD" })).ok;
}

/**
 * The packages of the plugins on npm whose version on `dist` (at `ref`) npm does not have, and what
 * is wrong with each one that cannot be made: it holds back none of the others.
 */
export async function missing(
  root: string,
  ref: string,
  ledger: Ledger,
  has: typeof npmHas = npmHas,
): Promise<{ packages: NpmPackage[]; problems: string[] }> {
  const packages: NpmPackage[] = [];
  const problems: string[] = [];
  for (const plugin of npmPlugins(root)) {
    const version = ledger[plugin]?.version;
    // Marked and not released yet: the next run after its release finds it.
    if (!version) continue;
    try {
      const have = await has(npmName(plugin));
      if (!have)
        throw new Error(
          `${npmName(plugin)} is not on npm: publish its first version with \`pnpm npm-first ${plugin}\`, then run this again`,
        );
      if (!have.versions.has(version))
        packages.push(npmPackage(plugin, releasedFiles(root, ref, plugin)));
    } catch (e) {
      problems.push((e as Error).message);
    }
  }
  return { packages, problems };
}

/** Writes a package's folder, `<out>/pi-<plugin>`, and returns its name. Refuses one that holds files. */
export function stage(pkg: NpmPackage, out: string): string {
  const folder = pkg.name.split("/")[1] as string;
  const dir = join(out, folder);
  if (existsSync(dir) && readdirSync(dir).length > 0)
    throw new Error(`${dir} is not empty: name another folder with --out`);
  for (const [path, content] of pkg.files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return folder;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      build: { type: "string" },
      missing: { type: "boolean", default: false },
      result: { type: "string" },
      remote: { type: "string", default: "origin" },
    },
  });
  const root = rootOf();
  const plugin = positionals[0];
  if (values.missing ? plugin || values.build || !values.out : !plugin) {
    console.error(
      "usage: pnpm npm-package <plugin> [--out <folder>] [--build <folder>], or npm.ts --missing --out <folder> [--result <file>]",
    );
    process.exit(1);
  }

  if (values.build) {
    const pkg = npmPackage(plugin!, builtFiles(root, resolve(values.build)));
    const out = resolve(values.out ?? join(root, ".out/npm-try"));
    console.log(
      `${join(out, stage(pkg, out))}\nFrom a build, not a release: try it, don't publish it.`,
    );
    return;
  }

  const { ledger } = fetchState(root, values.remote);
  if (!ledger) throw new Error(`${DIST_BRANCH} holds no releases yet`);

  if (values.missing) {
    const out = resolve(values.out!);
    const found = await missing(root, "FETCH_HEAD", ledger);
    const packages = found.packages.map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      folder: stage(pkg, out),
    }));
    if (values.result) writeFileSync(values.result, JSON.stringify(packages) + "\n");
    console.log(
      packages.length > 0
        ? packages.map((pkg) => `${pkg.name} ${pkg.version}`).join("\n")
        : found.problems.length > 0
          ? "nothing to publish"
          : "npm has every release",
    );
    for (const problem of found.problems)
      console.error(process.env.GITHUB_ACTIONS ? `::error::${problem}` : `npm: ${problem}`);
    if (found.problems.length > 0) process.exitCode = 1;
    return;
  }

  const held = ledger[plugin!];
  if (held?.kind !== "plugin") throw new Error(`${DIST_BRANCH} holds no plugin ${plugin}`);
  const pkg = npmPackage(plugin!, releasedFiles(root, "FETCH_HEAD", plugin!));
  const out = resolve(values.out ?? join(root, `.out/npm/${pkg.version}`));
  const dir = join(out, stage(pkg, out));
  console.log(`${dir}\nAs released. \`pnpm npm-first ${plugin}\` publishes a first version.`);
}

if (import.meta.main)
  await main().catch((e: unknown) => {
    console.error(`npm: ${(e as Error).message}`);
    process.exit(1);
  });
