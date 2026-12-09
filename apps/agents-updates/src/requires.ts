/**
 * What a Herdr UI artifact needs that it does not bring, checked where it is deployed.
 *
 * The artifact says so itself, in `herdr-ui.json` at its root (written by the app's build, see
 * `apps/herdr-ui/src/lib/manifest.ts`): the commands each mod runs, the mods Herdr ships that a
 * layout or a mod names, and the lowest Herdr the mods are tested on. Herdr never reads that file
 * and it is not deployed; this reads it from the artifact and says what is missing, one line each.
 *
 * It only ever warns. A missing command breaks one mod's feature, not the window, and the tree is
 * deployed either way. It runs where a person asked (`agents update`, `agents status`) and not in
 * `agents deploy-ui`: an activation's `PATH` is not the one Herdr's mods run their commands with,
 * so a check there would report what is not missing.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { delimiter, join } from "node:path";
import type { Environment } from "./core/paths.ts";

/** The manifest's file, at the artifact's root beside `mods/` and `layouts/`. */
export const MANIFEST_FILE = "herdr-ui.json";

/** The command that names the installed Herdr's version, and how long it may take. */
const HERDR_APP = "herdr-app";
const VERSION_TIMEOUT_MS = 2000;

export type UiRequires = {
  /** The lowest Herdr the mods are tested on. */
  herdr?: string;
  /** Each mod, with the commands it runs and the mods it opens. */
  mods: Record<string, { programs: string[]; mods: string[] }>;
  /** Each layout, with the mods it places. */
  layouts: Record<string, { mods: string[] }>;
  /** Mods named above that the artifact does not hold: Herdr's own. */
  shipped: string[];
};

/** What the checks ask of the machine. The specs answer for it. */
export type Probe = {
  /** Whether a command is on `PATH`. */
  has(program: string): boolean;
  /** Whether a file exists. */
  exists(path: string): boolean;
  /** The installed Herdr's version, or nothing when it cannot be asked. */
  herdrVersion(): string | undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const names = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((v) => typeof v === "string")
    ? (value as string[])
    : undefined;

/** The manifest as an object of the expected shape, or nothing for anything else. */
export function parseRequires(value: unknown): UiRequires | undefined {
  if (!isRecord(value) || !isRecord(value.mods) || !isRecord(value.layouts)) return undefined;
  const shipped = names(value.shipped);
  if (!shipped) return undefined;
  if (value.herdr !== undefined && typeof value.herdr !== "string") return undefined;
  const mods: UiRequires["mods"] = {};
  for (const [name, mod] of Object.entries(value.mods)) {
    const programs = isRecord(mod) ? names(mod.programs) : undefined;
    const opens = isRecord(mod) ? names(mod.mods) : undefined;
    if (!programs || !opens) return undefined;
    mods[name] = { programs, mods: opens };
  }
  const layouts: UiRequires["layouts"] = {};
  for (const [name, layout] of Object.entries(value.layouts)) {
    const places = isRecord(layout) ? names(layout.mods) : undefined;
    if (!places) return undefined;
    layouts[name] = { mods: places };
  }
  return { ...(value.herdr ? { herdr: value.herdr } : {}), mods, layouts, shipped };
}

/** `1.2.3` as numbers, or nothing for a version that is not dotted numbers. */
function versionParts(version: string): number[] | undefined {
  const match = /^(\d+(?:\.\d+)*)/.exec(version.trim());
  return match ? match[1]!.split(".").map(Number) : undefined;
}

/** Whether `have` is lower than `want`; false when either cannot be read as a version. */
export function olderThan(have: string, want: string): boolean {
  const a = versionParts(have);
  const b = versionParts(want);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const delta = (a[i] ?? 0) - (b[i] ?? 0);
    if (delta !== 0) return delta < 0;
  }
  return false;
}

/** `a`, `a and b`, `a, b and c`. */
const listed = (items: readonly string[]): string =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * What the artifact requires and `target` (where it is deployed) or the machine lacks: one line
 * each, in a stable order, and none when everything is there.
 */
export function unmet(requires: UiRequires, target: string, probe: Probe): string[] {
  const problems: string[] = [];

  if (requires.herdr) {
    const have = probe.herdrVersion();
    if (have !== undefined && olderThan(have, requires.herdr)) {
      problems.push(
        `Herdr ${have} is older than ${requires.herdr}, the lowest version these mods are tested on`,
      );
    }
  }

  const users = new Map<string, string[]>();
  for (const [mod, needs] of Object.entries(requires.mods)) {
    for (const program of needs.programs) users.set(program, [...(users.get(program) ?? []), mod]);
  }
  for (const program of [...users.keys()].sort()) {
    if (probe.has(program)) continue;
    const mods = users.get(program)!.sort();
    problems.push(
      `${program} is not on PATH; ${listed(mods)} ${mods.length === 1 ? "runs" : "run"} it`,
    );
  }

  const absent = [...requires.shipped]
    .sort()
    .filter((name) => !probe.exists(join(target, "mods", name, "mod.json")));
  if (absent.length > 0 && absent.length === requires.shipped.length) {
    // None at all: Herdr has not run here yet, and it writes its own mods when it starts.
    problems.push(
      `none of Herdr's own mods (${listed(absent)}) are in ${join(target, "mods")} yet; ` +
        "Herdr writes them there when it starts",
    );
    return problems;
  }
  for (const name of absent) {
    const by = [
      ...Object.entries(requires.layouts)
        .filter(([, layout]) => layout.mods.includes(name))
        .map(([layout]) => `the ${layout} layout`),
      ...Object.entries(requires.mods)
        .filter(([, mod]) => mod.mods.includes(name))
        .map(([mod]) => mod),
    ].sort();
    problems.push(
      `Herdr's own mod ${name} is not in ${join(target, "mods")}; ${listed(by)} ` +
        `${by.length === 1 ? "uses" : "use"} it`,
    );
  }
  return problems;
}

/** The machine as it is: `PATH` from `env`, the filesystem, and the installed `herdr-app`. */
export function machineProbe(env: Environment): Probe {
  const dirs = (env.PATH ?? "").split(delimiter).filter(Boolean);
  const find = (program: string): string | undefined => {
    for (const dir of dirs) {
      const file = join(dir, program);
      try {
        fs.accessSync(file, fs.constants.X_OK);
        if (fs.statSync(file).isFile()) return file;
      } catch {
        // Not here: the next directory may have it.
      }
    }
    return undefined;
  };
  return {
    has: (program) => find(program) !== undefined,
    exists: (path) => fs.existsSync(path),
    herdrVersion() {
      const app = find(HERDR_APP);
      if (!app) return undefined;
      try {
        const out = execFileSync(app, ["--version"], {
          encoding: "utf8",
          timeout: VERSION_TIMEOUT_MS,
          stdio: ["ignore", "pipe", "ignore"],
        });
        return /(\d+(?:\.\d+)+)/.exec(out)?.[1];
      } catch {
        return undefined;
      }
    },
  };
}

/**
 * The lines to say about the artifact at `source`, deployed into `target`. An artifact with no
 * manifest (one built before there was one) has nothing to say; one whose manifest cannot be read
 * says that and nothing else. Never throws: a report is not what fails a deploy.
 */
export function requirementProblems(source: string, target: string, probe: Probe): string[] {
  const file = join(source, MANIFEST_FILE);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  let requires: UiRequires | undefined;
  try {
    requires = parseRequires(JSON.parse(text));
  } catch {
    requires = undefined;
  }
  if (!requires)
    return [`${file} is not a manifest this tool reads, so nothing it requires is checked`];
  return unmet(requires, target, probe);
}
