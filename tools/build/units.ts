// The units that carry a version: a plugin (`plugins/<name>` with a Claude or pi half), a skill
// (`skills/<name>/SKILL.md`) and a Pi Roam plugin (`roam/<name>`, the unit `roam-<name>`). Shared by `pnpm release`, the release plan and the specs.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { frontmatter } from "./frontmatter.ts";
import { readProducts, roamUnit } from "./products.ts";
import { isSemver } from "./version.ts";

export type Unit = {
  name: string;
  kind: "plugin" | "skill" | "roam";
  /** The folder in the repo, `plugins/<name>`, `skills/<name>` or `roam/<name>`. */
  folder: string;
  /** The file that carries the version, relative to the root. */
  file: string;
  version: string;
  /** Its changelog, relative to the root. */
  changelog: string;
  /** False for a plugin whose package.json sets `"private": true`: built and run, on no list. */
  released: boolean;
};

function semver(file: string, value: unknown, field: string): string {
  if (!isSemver(value)) throw new Error(`${file}: ${field} must be a semver version`);
  return value;
}

function pluginUnit(root: string, name: string): Unit | undefined {
  const file = `plugins/${name}/package.json`;
  if (!existsSync(join(root, file))) return undefined;
  let pkg: {
    version?: unknown;
    claude?: unknown;
    pi?: unknown;
    agy?: unknown;
    private?: unknown;
  };
  try {
    pkg = JSON.parse(readFileSync(join(root, file), "utf8")) as typeof pkg;
  } catch (e) {
    throw new Error(`${file}: not JSON: ${(e as Error).message}`);
  }
  if (!pkg.claude && !pkg.pi && !pkg.agy) return undefined;
  return {
    name,
    kind: "plugin",
    folder: `plugins/${name}`,
    file,
    version: semver(file, pkg.version, "`version`"),
    changelog: `plugins/${name}/CHANGELOG.md`,
    released: pkg.private !== true,
  };
}

function skillUnit(root: string, name: string): Unit | undefined {
  const file = `skills/${name}/SKILL.md`;
  if (!existsSync(join(root, file))) return undefined;
  const metadata = frontmatter(file, readFileSync(join(root, file), "utf8")).data.metadata;
  const value = metadata && typeof metadata === "object" ? metadata.version : undefined;
  return {
    name,
    kind: "skill",
    folder: `skills/${name}`,
    file,
    version: semver(file, value, "`metadata.version`"),
    changelog: `skills/${name}/CHANGELOG.md`,
    released: true,
  };
}

/** The Pi Roam plugin in `roam/<folder>`, whose version is in its `plugin.json`. */
function roamPluginUnit(root: string, folder: string): Unit | undefined {
  const file = `roam/${folder}/plugin.json`;
  if (!existsSync(join(root, file))) return undefined;
  const { version } = JSON.parse(readFileSync(join(root, file), "utf8")) as { version?: unknown };
  return {
    name: roamUnit(folder),
    kind: "roam",
    folder: `roam/${folder}`,
    file,
    version: semver(file, version, "`version`"),
    changelog: `roam/${folder}/CHANGELOG.md`,
    released: true,
  };
}

/** The unit `<name>`, with the version it carries now: a plugin, a skill or `roam-<name>`. */
export function findUnit(root: string, name: string): Unit | undefined {
  const products = readProducts(root);
  if (name in products.plugins) return pluginUnit(root, name);
  if (name in products.skills) return skillUnit(root, name);
  const roam = Object.keys(products.roam).find((folder) => roamUnit(folder) === name);
  return roam === undefined ? undefined : roamPluginUnit(root, roam);
}

/**
 * Every unit a release can publish, as the discovery index lists them: the plugins that are not
 * private, then the skills under `skills/`, then the Roam plugins. An unreleased skill sits under `unreleased/skills/`, which nothing here reads. A name
 * that is both a plugin and a skill is listed twice, for the plan to refuse.
 */
export function releasedUnits(root: string): Unit[] {
  const products = readProducts(root);
  const plugins = Object.keys(products.plugins).flatMap((name) => pluginUnit(root, name) ?? []);
  const skills = Object.keys(products.skills).flatMap((name) => skillUnit(root, name) ?? []);
  const roam = Object.keys(products.roam).flatMap((name) => roamPluginUnit(root, name) ?? []);
  return [...plugins.filter((unit) => unit.released), ...skills, ...roam];
}

/** Writes a unit's version where it keeps it, leaving every other byte of the file as it was. */
export function writeVersion(root: string, unit: Unit, version: string): void {
  const file = join(root, unit.file);
  const text = readFileSync(file, "utf8");
  let next: string;
  if (unit.kind !== "skill") {
    // The top-level key: two spaces deep, before any nested object's own `version`.
    next = text.replace(/^( {2}"version":\s*)"[^"]*"/m, `$1"${version}"`);
  } else {
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) throw new Error(`${unit.file}: no frontmatter`);
    const front = (m[1] as string).replace(
      /^(metadata:\s*\n(?:[ \t]+.*\n)*?[ \t]+version:[ \t]*).*$/m,
      `$1${version}`,
    );
    next = text.replace(m[1] as string, () => front);
  }
  if (next === text) throw new Error(`${unit.file}: found no version to rewrite`);
  writeFileSync(file, next);
  const written = findUnit(root, unit.name);
  if (written?.version !== version)
    throw new Error(`${unit.file}: the version did not read back as ${version}`);
}
