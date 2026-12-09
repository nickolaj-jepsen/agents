/**
 * What the artifact says about itself, in `herdr-ui.json` at its root: the Herdr it is tested on,
 * and what each mod needs that the artifact does not bring. Herdr never reads it. The deployer
 * (`apps/agents-updates`) does, and warns about what is missing where the files land.
 *
 * A mod states its needs in its own `mod.json`, under `requires`, a key the build takes out again
 * so that Herdr is handed its own manifest and nothing else:
 *
 *   "requires": { "programs": ["git", "gh"], "mods": ["menu"] }
 *
 * `programs` are the commands the mod runs, and `mods` the other mods it opens. A mod a layout or
 * another mod names that the artifact does not hold is one of Herdr's own: `shipped` lists them.
 */

export type Requires = { programs?: string[]; mods?: string[] };

/** A mod's `mod.json` as its source holds it: Herdr's keys, and `requires`. */
export type ModJson = Record<string, unknown> & { requires?: Requires };

export type Manifest = {
  /** The artifact's version, the app's `package.json` version. */
  version: string;
  /** The lowest Herdr the mods are tested on, when the app names one. */
  herdr?: string;
  /** Each mod the artifact holds, with the programs it runs and the mods it opens. */
  mods: Record<string, { programs: string[]; mods: string[] }>;
  /** Each layout, with the mods it places. */
  layouts: Record<string, { mods: string[] }>;
  /** Mods a layout or a mod names that the artifact does not hold: Herdr ships them. */
  shipped: string[];
};

/** A command or a mod: a plain name, nothing a shell or a path would read more into. */
const NAME = /^[a-z0-9][a-z0-9._-]*$/i;

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort();

function names(mod: string, key: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && NAME.test(v)))
    throw new Error(`mods/${mod}/mod.json: requires.${key} is a list of plain names`);
  return sorted(value as string[]);
}

/** The `mod.json` Herdr is handed: the source's, without what only the deployer reads. */
export function runtimeMod(mod: ModJson): Record<string, unknown> {
  const { requires: _, ...rest } = mod;
  return rest;
}

/** Every mod a layout places: each `"mod": "<name>"` anywhere in its tree. */
export function layoutMods(layout: unknown): string[] {
  const found: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if (key === "mod" && typeof value === "string") found.push(value);
      else walk(value);
    }
  };
  walk(layout);
  return sorted(found);
}

/** The artifact's manifest. A `requires` that is not two lists of plain names fails the build. */
export function manifest(o: {
  version: string;
  herdr?: string;
  mods: ReadonlyMap<string, ModJson>;
  layouts: ReadonlyMap<string, unknown>;
}): Manifest {
  const mods: Manifest["mods"] = {};
  for (const [name, mod] of [...o.mods].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const requires = mod.requires ?? {};
    if (requires === null || typeof requires !== "object" || Array.isArray(requires))
      throw new Error(`mods/${name}/mod.json: requires is an object`);
    const unknown = Object.keys(requires).filter((k) => k !== "programs" && k !== "mods");
    if (unknown.length)
      throw new Error(`mods/${name}/mod.json: requires has no ${unknown.join(", ")}`);
    mods[name] = {
      programs: names(name, "programs", requires.programs),
      mods: names(name, "mods", requires.mods),
    };
  }
  const layouts: Manifest["layouts"] = {};
  for (const [name, layout] of [...o.layouts].sort(([a], [b]) => (a < b ? -1 : 1)))
    layouts[name] = { mods: layoutMods(layout) };
  const named = [
    ...Object.values(mods).flatMap((m) => m.mods),
    ...Object.values(layouts).flatMap((l) => l.mods),
  ];
  return {
    version: o.version,
    ...(o.herdr ? { herdr: o.herdr } : {}),
    mods,
    layouts,
    shipped: sorted(named.filter((name) => !o.mods.has(name))),
  };
}
