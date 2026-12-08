/**
 * The packages with scenarios to drive: each plugin (`plugins/<name>`) and app (`apps/<name>`), with
 * scenarios in `src/e2e/`, and each kit component and the catalogue (`packages/ui/components/<name>`, `packages/ui/catalog`; scenarios in `e2e/`). A package is named for
 * its folder, kit packages `kit-<name>`; the name is the `plugin` of its scenario sets and what a
 * verb takes to pick it.
 */
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The checkout the driver works on: the one it is in, or with `AGENTS_DRIVE_ROOT` another, whose
 * scenarios and builds it plays (`compare` runs this checkout's driver on the base that way).
 */
export const repoRoot =
  process.env.AGENTS_DRIVE_ROOT ??
  resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export type E2EPackage = {
  /** `answer`, `kit-buttons`. */
  name: string;
  /** The package's folder. */
  dir: string;
  /** Where its `<harness>.scenarios.ts` files, fixtures and `__snapshots__` are. */
  e2e: string;
};

const dirs = (root: string): string[] =>
  existsSync(root)
    ? readdirSync(root, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
        .map((e) => e.name)
        .sort()
    : [];

/** Where a package that is no kit component lives: the plugins, then the other apps. */
const FOLDERS = ["plugins", "apps"];

/** The kit's folders: a component each under `components/`, then `core` and the catalogue. */
export const KIT_FOLDERS = ["packages/ui/components", "packages/ui"];

/**
 * The folder of kit package `@agents/kit-<name>` in the checkout `root`: `packages/ui/components/<name>`
 * for a component, `packages/ui/core` and `packages/ui/catalog` for the other two.
 */
export function kitDirIn(root: string, name: string): string {
  const dirs = KIT_FOLDERS.map((parent) => join(root, parent, name));
  return dirs.find((dir) => existsSync(join(dir, "package.json"))) ?? dirs[0]!;
}

/**
 * The folder of package `name` in the checkout `root`: `kitDirIn` for `kit-<c>`, else
 * `plugins/<name>`, or `apps/<name>` for an app that is no plugin (`claude-footer`).
 */
export function packageDirIn(root: string, name: string): string {
  if (name.startsWith("kit-")) return kitDirIn(root, name.slice("kit-".length));
  const dirs = FOLDERS.map((parent) => join(root, parent, name));
  return dirs.find((dir) => existsSync(join(dir, "package.json"))) ?? dirs[0]!;
}

/**
 * Every package with an e2e folder: plugins and apps first, then the kit's. A package.json `private`
 * flag does not hide it here: an unreleased plugin still plays from its local build.
 */
export function e2ePackages(): E2EPackage[] {
  const out: E2EPackage[] = [];
  for (const parent of FOLDERS)
    for (const name of dirs(join(repoRoot, parent))) {
      const dir = join(repoRoot, parent, name);
      if (existsSync(join(dir, "src", "e2e")))
        out.push({ name, dir, e2e: join(dir, "src", "e2e") });
    }
  for (const parent of KIT_FOLDERS)
    for (const name of dirs(join(repoRoot, parent))) {
      const dir = join(repoRoot, parent, name);
      if (existsSync(join(dir, "e2e")))
        out.push({ name: `kit-${name}`, dir, e2e: join(dir, "e2e") });
    }
  return out;
}

/** The package named `name`, or undefined. */
export const e2ePackage = (name: string): E2EPackage | undefined =>
  e2ePackages().find((p) => p.name === name);

/** The package whose folder `cwd` is, if any. */
export const e2ePackageAt = (cwd: string): E2EPackage | undefined =>
  e2ePackages().find((p) => p.dir === cwd);

/**
 * Where a package's mod and pi extension are built to: `dist/`, which `pnpm turbo run build` writes.
 * A plugin's or app's, or the catalogue's (`kit-catalog`, the one kit package that is a mod).
 */
export const distOf = (name: string): string => join(packageDirIn(repoRoot, name), "dist");
