// The repo's content, read from its sources; shared by the README generator and the site. Run by
// node as it stands: no enums or other syntax Node's type stripping can't erase.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { type Bundle as BundleSpec, membersOf, readBundles } from "./bundles.ts";
import { parseChangelog, type Section } from "./changelog.ts";
import { CLAUDE_CODE } from "./engine.ts";
import { frontmatter as parseFrontmatter } from "./frontmatter.ts";
import { readProducts, repoRoot } from "./products.ts";
import { isSemver, tagName, tierOf, type Tier } from "./version.ts";

export type { Section, Tier };

export const SITE_URL = "https://nickolaj-jepsen.github.io/agents";
export const REPO_URL = "https://github.com/nickolaj-jepsen/agents";

export type Harness = "claude" | "pi";
export type Video = {
  mp4: string;
  poster: string;
  caption: string;
  harness: Harness;
  width: number;
  height: number;
};
/** Where a picture was taken: the harness in a terminal, or Claude Code's VS Code extension. */
export type Surface = "terminal" | "vscode";
export type Still = {
  png: string;
  caption: string;
  harness: Harness;
  surface: Surface;
  width: number;
  height: number;
};
/**
 * A plugin's demos (one per harness, the first shown first) and stills: the terminal's from the
 * `media.json` each app's `media` task writes, then VS Code's from the `media-vscode.json` of
 * its `media:vscode`. Not committed: the Pages workflow records them before it builds.
 */
export type Media = { videos: Video[]; stills: Still[] };

/**
 * The licence a unit is under: its SPDX name, and the repo path of the text. The repo's own, at
 * its root, unless the unit's folder carries one, as a skill adapted from someone else's does.
 */
export type License = { id: string; file: string };

export type Plugin = {
  name: string;
  /** Absent in a checkout that states no licence. */
  license?: License;
  /** The one version (`version` in its package.json). */
  version: string;
  /** Its `CHANGELOG.md`, repo-relative, when it ships one. */
  changelog?: string;
  /** That changelog's sections, newest first, `Unreleased` among them; none without the file. */
  changes: Section[];
  /** Its one line: `description` in its package.json, which its manifests carry too. */
  tagline: string;
  requires: string[];
  order: number;
  /** How finished it is, read from the version: an unfinished one is listed last, under a notice. */
  tier: Tier;
  harness: { claude: boolean; pi: boolean; agy: boolean };
  install: { claude?: string; pi?: string; agy?: string };
  /** Its package on npm, which pi then installs it from; absent for one that is not there. */
  npm?: string;
  body: string;
  path: string;
  media?: Media;
};

export type Skill = {
  name: string;
  /** Absent in a checkout that states no licence. */
  license?: License;
  /** The one version (`metadata.version` in its SKILL.md). */
  version: string;
  description: string;
  summary: string;
  category: string;
  /** How finished it is, read from the version: an unfinished one is listed last in its category. */
  tier: Tier;
  credit?: string;
  argumentHint?: string;
  install: string[];
  /** The same install at its release tag: what pins a skill to the version it shows. */
  pinnedInstall: string;
  /** Its `CHANGELOG.md`, repo-relative, when it keeps one. */
  changelog?: string;
  /** That changelog's sections, newest first, `Unreleased` among them; none without the file. */
  changes: Section[];
  /** The skills it reads or loads (`metadata.uses`), which a bundle installs with it. */
  uses: string[];
  /** The bundles that install it, by name. */
  bundles: string[];
  body: string;
  path: string;
  files: string[];
  /** Lines in SKILL.md, frontmatter included: the page counts what it offers to open. */
  lines: number;
};

/** A Pi Roam plugin (`roam/<folder>`), read from the files Roam itself reads: it has no frontmatter. */
export type RoamPlugin = {
  /** Its folder under `roam/`, which names its page. */
  folder: string;
  /** The name Roam knows it by, `fireproof.<short>`. */
  name: string;
  title: string;
  license?: License;
  version: string;
  tagline: string;
  tier: Tier;
  changelog: string;
  changes: Section[];
  install: string;
  /** Its README, less the `# Title` Roam asks for. */
  body: string;
  path: string;
};

export type Category = { slug: string; title: string; blurb?: string; skills: Skill[] };

/** A named set of skills installed together (bundles.ts), with the ways to install it. */
export type Bundle = BundleSpec & {
  /** Every skill it installs, in name order. */
  members: string[];
  install: { claude: string; skills: string };
};
export type Doc = { slug: string; title: string; body: string; path: string };
/** The constants both readers print, carried with the model so neither imports this module. */
export type Meta = {
  repoUrl: string;
  siteUrl: string;
  inProgress: string;
  /** Installs every skill at once: with the skills CLI, or as one Claude Code plugin. */
  everySkill: { skills: string; claude: string };
  /** The lowest Claude Code every mod's manifest asks for (engine.ts). */
  claudeCode: string;
  /** The repo's own licence; absent in a checkout that states none. */
  license?: License;
};
export type Content = {
  meta: Meta;
  intro: string;
  install: string;
  plugins: Plugin[];
  skills: Skill[];
  bundles: Bundle[];
  roam: RoamPlugin[];
  categories: Category[];
  docs: Doc[];
};

/** The skill categories in display order. An unfinished skill (0.0.x) stays in its own, listed last. */
export const CATEGORIES: { slug: string; title: string; blurb?: string }[] = [
  { slug: "plan-build-ship", title: "Plan, build and ship" },
  { slug: "understand-decide", title: "Understand and decide" },
  { slug: "clean-up", title: "Clean up" },
  {
    slug: "harnesses",
    title: "Harnesses",
    blurb: "Each starts the real program and drives it with keys, screenshots and logs.",
  },
  { slug: "utilities", title: "Utilities" },
  {
    slug: "modified-public",
    title: "Adapted from others",
    blurb:
      "Other people's skills, changed to fit how I work. Each credits its original, which is the one to prefer.",
  },
];

/** The longest a one-liner may be: two lines of a home-page tile. */
export const LINE_MAX = 100;

/**
 * What is wrong with a unit's one-liner (a plugin's `description`, a skill's `metadata.summary`, a
 * bundle's `tagline`); empty when it is in order. They are read side by side on the home page, so
 * they share a shape: one sentence that opens with a capital and ends with a period, short enough
 * for a tile. That it is a verb phrase with the unit as its subject ("Moves a session…") is the
 * rule a check cannot hold; the developer guide states it.
 */
export function lineProblems(line: string): string[] {
  const problems: string[] = [];
  if (line.length > LINE_MAX)
    problems.push(`is ${line.length} characters; ${LINE_MAX} is the most`);
  if (!/^[A-Z]/.test(line)) problems.push("must open with a capital letter");
  if (!line.endsWith(".")) problems.push("must end with a period");
  return problems;
}

/** What an unfinished plugin or skill (0.0.x) says about itself. */
export const IN_PROGRESS = "Unfinished, and not ready for anyone else to use.";

/** The repo as GitHub, the marketplace and the skills CLI name it. */
export const REPO = "nickolaj-jepsen/agents";

/**
 * Installs with the skills CLI from a ref: the `dist` branch, which holds each skill at its
 * released version, or a release tag. Without one the CLI reads main, where an edit has no version
 * yet. `@<skill>` after the ref picks one skill, and a folder after the repo installs what is in it.
 * Quoted, because zsh's extended globbing reads a bare `#`.
 */
const skillsAdd = ({
  skill,
  folder,
  ref = "dist",
}: {
  skill?: string;
  folder?: string;
  ref?: string;
}) => `npx skills add '${REPO}${folder ? `/${folder}` : ""}#${ref}${skill ? `@${skill}` : ""}'`;

/** Installs a marketplace entry by its name, and adds the marketplace first where it is not there. */
const claudeInstall = (entry: string): string =>
  `claude plugin install ${entry} --marketplace ${REPO}`;

/** Where a pi install that is not from npm keeps its clone of `dist`: pi runs a package from there. */
const CHECKOUT = "~/.nickolaj-agents";
/**
 * Clones `dist`, or updates the clone an earlier install made. pi can't install one folder of a git
 * source, so the clone is ours to keep. Cloning goes first: a first install then prints no error.
 */
const FETCH = `git clone --branch dist ${REPO_URL} ${CHECKOUT} || git -C ${CHECKOUT} pull`;

/** The npm org a pi half is published in. An org cannot be renamed, nor a package moved out of it. */
const NPM_SCOPE = "@fireproofed";

/**
 * The npm name of a plugin's pi half. The org holds more than this repo, so a name says first what
 * it is for; docs/releases.md has the rule.
 */
export const npmName = (plugin: string): string => `${NPM_SCOPE}/pi-${plugin}`;

export const npmInstall = (plugin: string): string => `pi install npm:${npmName(plugin)}`;

/** Installs every Roam plugin here at its released version: Roam takes a git source whole. */
export const ROAM_INSTALL = `pi-roam plugin install git:github.com/${REPO}@dist`;

export { repoRoot };

function frontmatter(file: string): { data: Record<string, any>; body: string; lines: number } {
  const text = readFileSync(file, "utf8");
  const { data, body } = parseFrontmatter(file, text);
  return {
    data,
    body,
    lines: text.trimEnd().split(/\r?\n/).length,
  };
}

function str(file: string, data: Record<string, any>, key: string): string {
  const v = data[key];
  if (typeof v !== "string" || v === "")
    throw new Error(`${file}: frontmatter \`${key}\` must be a non-empty string`);
  return v;
}

/** A version is one semver string, wherever it is written. */
function version(file: string, value: unknown, field: string): string {
  if (!isSemver(value)) throw new Error(`${file}: ${field} must be a semver version`);
  return value;
}

/** `status` was a flag kept by hand; the version says it now (`tierOf`). */
function noStatus(file: string, data: Record<string, unknown>, field: string): void {
  if (data.status !== undefined)
    throw new Error(
      `${file}: drop ${field}: the version says how finished it is (0.0.x is unfinished, below 1.0.0 a pre-release)`,
    );
}

/** The repo's own licence: the `license` its package.json names, with the text in `LICENSE`. */
function repoLicense(root: string): License | undefined {
  const file = join(root, "package.json");
  if (!existsSync(file) || !existsSync(join(root, "LICENSE"))) return undefined;
  const id = (JSON.parse(readFileSync(file, "utf8")) as { license?: unknown }).license;
  return typeof id === "string" && id !== "" ? { id, file: "LICENSE" } : undefined;
}

/** The licences a `LICENSE` file is told by, from the line it opens with. */
const KNOWN_LICENSES: [RegExp, string][] = [
  [/^MIT License\b/, "MIT"],
  [/^\s*Apache License\b/, "Apache-2.0"],
  [/^\s*GNU GENERAL PUBLIC LICENSE\b/, "GPL"],
];

/**
 * The licence of a unit in `folder` (repo-relative): the one its own `LICENSE` states, named when
 * its first line is one we know, else the repo's.
 */
function licenseOf(root: string, folder: string, repo: License | undefined): License | undefined {
  const own = join(root, folder, "LICENSE");
  if (!existsSync(own)) return repo;
  const first = readFileSync(own, "utf8").trimStart().split("\n")[0] ?? "";
  const id = KNOWN_LICENSES.find(([re]) => re.test(first))?.[1] ?? "its own";
  return { id, file: `${folder}/LICENSE` };
}

/** The sections of a unit's changelog, or none when it keeps no file. */
function readChanges(file: string): Section[] {
  return existsSync(file) ? parseChangelog(readFileSync(file, "utf8")).sections : [];
}

function readMedia(root: string, name: string): Media | undefined {
  const read = (file: string) => {
    const path = join(root, "plugins", name, "media", file);
    return existsSync(path)
      ? (JSON.parse(readFileSync(path, "utf8")) as Partial<Media>)
      : undefined;
  };
  // Two recorders, each in a derivation of its own, so each writes a manifest of its own.
  const terminal = read("media.json");
  const vscode = read("media-vscode.json");
  if (!terminal && !vscode) return undefined;
  return {
    videos: terminal?.videos ?? [],
    stills: [
      ...(terminal?.stills ?? []).map((s) => ({ ...s, surface: "terminal" as const })),
      ...(vscode?.stills ?? []).map((s) => ({
        ...s,
        harness: "claude" as const,
        surface: "vscode" as const,
      })),
    ],
  };
}

function loadPlugins(root: string): Plugin[] {
  const repo = repoLicense(root);
  // The plugins the discovery index lists: `private` ones are dropped below.
  return Object.keys(readProducts(root).plugins)
    .flatMap((name): Plugin[] => {
      const dir = join(root, "plugins", name);
      const pkgFile = join(dir, "package.json");
      const pkg = existsSync(pkgFile)
        ? (JSON.parse(readFileSync(pkgFile, "utf8")) as Record<string, unknown>)
        : {};
      const harness = {
        claude: "claude" in pkg,
        pi: "pi" in pkg,
        agy: "agy" in pkg,
      };
      // A manifest with no harness half is not a plugin.
      if (!harness.claude && !harness.pi && !harness.agy) return [];
      // `"private": true` is the unreleased state: it is dropped before it becomes a plugin, so it
      // has no page, no home-page row and no README count, and the marketplace must not list it.
      if (pkg.private === true) return [];
      const pluginVersion = version(pkgFile, pkg.version, "`version`");
      const file = join(dir, "README.md");
      const { data, body } = frontmatter(file);
      if (!Array.isArray(data.requires ?? []) || !Number.isInteger(data.order))
        throw new Error(`${file}: frontmatter needs \`requires\` (list) and \`order\` (integer)`);
      noStatus(file, data, "`status`");
      // The one line is the package's `description`, which the manifests carry too: a second copy
      // in the README said something else within a release.
      if (data.tagline !== undefined)
        throw new Error(
          `${file}: drop \`tagline\`: the plugin's one line is \`description\` in its package.json`,
        );
      if (typeof pkg.description !== "string" || pkg.description === "")
        throw new Error(
          `${pkgFile}: \`description\` must be a non-empty string: it is the plugin's one line`,
        );
      const install: Plugin["install"] = {};
      // A released Claude half is on the marketplace (marketplace.ts), which is written from the same facts.
      if (harness.claude) install.claude = claudeInstall(name);
      // The built package at its released version, from npm or dist: a plugin's source imports the workspace.
      const onNpm = pkg.npm === true;
      if (harness.pi)
        install.pi = onNpm ? npmInstall(name) : `${FETCH} && pi install ${CHECKOUT}/${name}`;
      // Antigravity takes one folder of a branch by its URL, and copies it: run again, it updates.
      if (harness.agy) install.agy = `agy plugin install ${REPO_URL}/tree/dist/${name}/agy`;
      const changelog = join(dir, "CHANGELOG.md");
      const license = licenseOf(root, `plugins/${name}`, repo);
      return [
        {
          name,
          ...(license ? { license } : {}),
          version: pluginVersion,
          ...(existsSync(changelog) ? { changelog: `plugins/${name}/CHANGELOG.md` } : {}),
          changes: readChanges(changelog),
          tagline: pkg.description,
          requires: (data.requires ?? []).map(String),
          order: data.order,
          tier: tierOf(pluginVersion),
          harness,
          install,
          ...(onNpm ? { npm: npmName(name) } : {}),
          body: body.trimEnd(),
          path: `plugins/${name}`,
          media: readMedia(root, name),
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(a.tier === "unfinished") - Number(b.tier === "unfinished") ||
        a.order - b.order ||
        a.name.localeCompare(b.name),
    );
}

/** What a tool leaves in a skill's folder: never part of the skill. */
const LEFTOVERS = new Set([".turbo", "node_modules", "__pycache__", ".venv"]);

function listFiles(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => !LEFTOVERS.has(e.name))
    .flatMap((e) =>
      e.isDirectory() ? listFiles(join(dir, e.name), base) : [relative(base, join(dir, e.name))],
    )
    .sort();
}

function loadSkills(root: string): Skill[] {
  const known = new Set(CATEGORIES.map((c) => c.slug));
  const repo = repoLicense(root);
  // Only `skills/` is read. An unreleased skill sits under `unreleased/skills/`, which no path here
  // touches: its folder is the state, so moving it into `skills/` is what lists it.
  return Object.keys(readProducts(root).skills).map((name): Skill => {
    const dir = join(root, "skills", name);
    const file = join(dir, "SKILL.md");
    const { data, body, lines } = frontmatter(file);
    const meta = (data.metadata ?? {}) as Record<string, unknown>;
    const category = meta.category;
    if (typeof category !== "string" || !known.has(category))
      throw new Error(
        `${file}: metadata.category must be one of ${CATEGORIES.map((c) => c.slug).join(", ")}`,
      );
    if (typeof meta.summary !== "string" || meta.summary === "")
      throw new Error(`${file}: metadata.summary must be a non-empty string`);
    const skillVersion = version(file, meta.version, "metadata.version");
    const uses = Array.isArray(meta.uses) ? meta.uses.map(String) : [];
    noStatus(file, meta, "`metadata.status`");
    const license = licenseOf(root, `skills/${name}`, repo);
    return {
      name,
      ...(license ? { license } : {}),
      version: skillVersion,
      description: str(file, data, "description"),
      summary: meta.summary,
      category,
      tier: tierOf(skillVersion),
      ...(typeof meta.credit === "string" ? { credit: meta.credit } : {}),
      ...(typeof data["argument-hint"] === "string" ? { argumentHint: data["argument-hint"] } : {}),
      install: [skillsAdd({ skill: name })],
      pinnedInstall: skillsAdd({ skill: name, ref: tagName(name, skillVersion) }),
      ...(existsSync(join(dir, "CHANGELOG.md"))
        ? { changelog: `skills/${name}/CHANGELOG.md` }
        : {}),
      changes: readChanges(join(dir, "CHANGELOG.md")),
      uses,
      bundles: [],
      body: body.trimEnd(),
      path: `skills/${name}`,
      // The changelog stays on main: it is not part of what a skill installs.
      files: listFiles(dir).filter((f) => f !== "SKILL.md" && f !== "CHANGELOG.md"),
      lines,
    };
  });
}

function loadRoam(root: string): RoamPlugin[] {
  const repo = repoLicense(root);
  return Object.entries(readProducts(root).roam)
    .map(([folder, { dir: path }]): RoamPlugin => {
      const file = join(root, path, "plugin.json");
      const manifest = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      const { name, title, description } = manifest;
      for (const [key, value] of Object.entries({ name, title, description }))
        if (typeof value !== "string" || value === "")
          throw new Error(`${file}: \`${key}\` must be a non-empty string`);
      const readme = readFileSync(join(root, path, "README.md"), "utf8");
      if (!readme.startsWith(`# ${title}\n`))
        throw new Error(`${path}/README.md: must start with "# ${title}", the manifest's title`);
      const pluginVersion = version(file, manifest.version, "`version`");
      const license = licenseOf(root, path, repo);
      return {
        folder,
        name: name as string,
        title: title as string,
        ...(license ? { license } : {}),
        version: pluginVersion,
        tagline: description as string,
        tier: tierOf(pluginVersion),
        changelog: `${path}/CHANGELOG.md`,
        changes: readChanges(join(root, path, "CHANGELOG.md")),
        install: ROAM_INSTALL,
        body: readme.slice(readme.indexOf("\n")).trim(),
        path,
      };
    })
    .sort(
      (a, b) =>
        Number(a.tier === "unfinished") - Number(b.tier === "unfinished") ||
        a.name.localeCompare(b.name),
    );
}

function loadDocs(root: string): Doc[] {
  const dir = join(root, "docs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
    .sort()
    .map((f): Doc => {
      const text = readFileSync(join(dir, f), "utf8");
      const m = text.match(/^# (.+)\n+/);
      if (!m) throw new Error(`docs/${f}: must start with a "# Title"`);
      return {
        slug: f.slice(0, -3),
        title: m[1] as string,
        body: text.slice(m[0].length).trimEnd(),
        path: `docs/${f}`,
      };
    });
}

function readPart(root: string, name: string): string {
  const file = join(root, "docs", name);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}

/**
 * The bundles, each with its install commands; and each skill told which bundles install it. A
 * bundle the gate refuses (bundles.ts) is an error here too.
 */
function loadBundles(root: string, skills: Skill[]): Bundle[] {
  const { bundles, problems } = readBundles(root);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  const byName = new Map(skills.map((s) => [s.name, s]));
  return bundles.map((b): Bundle => {
    const members = membersOf(b);
    for (const m of members) byName.get(m)?.bundles.push(b.name);
    return {
      ...b,
      members,
      install: {
        claude: claudeInstall(b.name),
        skills: skillsAdd({ folder: b.path }),
      },
    };
  });
}

export function loadContent(root: string = repoRoot): Content {
  const repo = repoLicense(root);
  const plugins = loadPlugins(root);
  const skills = loadSkills(root);
  const bundles = loadBundles(root, skills);
  const categories = CATEGORIES.map((c) => ({
    ...c,
    skills: skills
      .filter((s) => s.category === c.slug)
      .sort(
        (a, b) =>
          Number(a.tier === "unfinished") - Number(b.tier === "unfinished") ||
          a.name.localeCompare(b.name),
      ),
  })).filter((c) => c.skills.length > 0);
  return {
    meta: {
      repoUrl: REPO_URL,
      siteUrl: SITE_URL,
      inProgress: IN_PROGRESS,
      everySkill: { skills: skillsAdd({}), claude: claudeInstall("skills") },
      claudeCode: CLAUDE_CODE,
      ...(repo ? { license: repo } : {}),
    },
    intro: readPart(root, "_intro.md"),
    install: readPart(root, "_install.md"),
    plugins,
    skills,
    bundles,
    roam: loadRoam(root),
    categories,
    docs: loadDocs(root),
  };
}
