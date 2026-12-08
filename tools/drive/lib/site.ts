import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { checkoutRoot, type HarnessName } from "./harness.ts";
import { e2ePackage, e2ePackages } from "./packages.ts";
import type { ScenarioSet } from "./scenario.ts";
import type { SiteDemo, SiteSet } from "@agents/testkit/site.ts";
import type { Size } from "./session.ts";

/** The terminal a site scenario runs in unless it sets `size`: wide enough for a ~1000px column. */
export const SITE_SIZE: Size = [120, 34];

/** Image scale: 1 gives 1278x818 px for 120x34 cells. */
export const ZOOM = 1;
/** A recording renders at twice an image's size for the same zoom; this makes it the poster's. */
export const VIDEO_ZOOM = 0.5;
/** Frames per second of a recording, capped: a terminal changes in bursts. Under ~25 a fast typist's keys merge into one frame. */
export const FPS = 30;
/** Seconds a quiet stretch of a recording is cut to at most. */
export const IDLE = 6;

/** What the site's check allows a file. */
export const BUDGET = { mp4: 1024 * 1024, png: 300 * 1024 };

/** The VS Code window a `vscode` picture is taken in: cage's output, wide enough that a pane docks beside the chat. */
export const VSCODE_SIZE: Size = [1280, 720];
/** The VS Code recorder's manifest beside `media.json`, which the terminal's recorder writes. */
export const VSCODE_MANIFEST = "media-vscode.json";
/** A file of `site/media/<plugin>/` that the VS Code recorder writes, and the terminal's leaves alone. */
export const isVscodeFile = (name: string) =>
  name === VSCODE_MANIFEST || name.startsWith("vscode-");

export {
  pace,
  poster,
  site,
  slow,
  slowPress,
  type SiteDemo,
  type SiteScenario,
  type SiteSet,
  type SiteVscode,
} from "@agents/testkit/site.ts";

/** A scenario file's plugins: every `site.scenarios.ts` of an app's e2e folder. */
export function siteFiles(only: string[] = []): { plugin: string; file: string }[] {
  const out: { plugin: string; file: string }[] = [];
  for (const plugin of only.length > 0 ? only : listPlugins()) {
    const pkg = e2ePackage(plugin);
    const file = pkg && join(pkg.e2e, "site.scenarios.ts");
    if (file && existsSync(file)) out.push({ plugin, file });
    else if (only.length > 0) throw new Error(`no site.scenarios.ts in ${plugin}'s e2e folder`);
  }
  return out;
}

const listPlugins = () => e2ePackages().map((p) => p.name);

/** A set's demos with their harness and file name: `demo` for the first, `demo-<harness>` after. */
export function demosOf(set: SiteSet): { demo: SiteDemo; harness: HarnessName; base: string }[] {
  const list = set.demo === undefined ? [] : Array.isArray(set.demo) ? set.demo : [set.demo];
  const out = list.map((demo, i) => {
    const harness = demo.harness ?? "claude";
    return { demo, harness, base: i === 0 ? "demo" : `demo-${harness}` };
  });
  if (new Set(out.map((d) => d.harness)).size !== out.length)
    throw new Error(`${set.plugin}: one demo per harness`);
  return out;
}

/** The scenarios of one harness as a regular scenario set, so `resolveScenario` can read them. */
export function asSet(set: SiteSet, harness: HarnessName): ScenarioSet {
  const scenarios: ScenarioSet["scenarios"] = {};
  const demo = demosOf(set).find((d) => d.harness === harness)?.demo;
  if (demo) scenarios.demo = { size: SITE_SIZE, ...demo };
  for (const [name, s] of Object.entries(set.stills))
    if ((s.harness ?? "claude") === harness) scenarios[name] = { size: SITE_SIZE, ...s };
  return { plugin: set.plugin, harness, scenarios };
}

/** A PNG's pixel size, from its header. */
export function pngSize(path: string) {
  const head = readFileSync(path).subarray(16, 24);
  return { width: head.readUInt32BE(0), height: head.readUInt32BE(4) };
}

export const kb = (path: string) => `${(statSync(path).size / 1024).toFixed(0)} KB`;

export const onPath = (tool: string) => {
  try {
    execFileSync("sh", ["-c", `command -v ${tool}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

/** `file` brought under `budget` bytes by a pass of a tool that is not part of the repo's shell, or left as is. */
export function squeeze(file: string, budget: number) {
  // A PNG within 15% of its budget is squeezed too, so a run that comes out a little larger still fits.
  if (statSync(file).size <= (file.endsWith(".png") ? budget * 0.85 : budget)) return;
  if (file.endsWith(".png")) {
    const args = ["-o", "4", "--strip", "all", "-q", file];
    if (onPath("oxipng")) execFileSync("oxipng", args, { stdio: "inherit" });
    else
      execFileSync("nix", ["run", "--inputs-from", checkoutRoot, "nixpkgs#oxipng", "--", ...args], {
        stdio: "inherit",
      });
  }
  if (statSync(file).size > budget)
    throw new Error(
      `${relative(checkoutRoot, file)} is ${kb(file)}, over its ${budget / 1024} KB budget`,
    );
}

/**
 * pngquant, then oxipng: a UI's flat colours and its text keep their edges in a palette at a
 * fraction of the size. 98 and 99 are a file pngquant left as it was.
 */
export function optimise(files: string[]) {
  if (files.length === 0) return;
  const script = [
    'pngquant --quality 85-100 --speed 1 --strip --skip-if-larger --force --ext .png -- "$@"; s=$?',
    '{ [ $s -eq 0 ] || [ $s -eq 98 ] || [ $s -eq 99 ]; } && oxipng --quiet --opt 4 --strip safe -- "$@"',
  ].join("; ");
  const args = ["-c", script, "sh", ...files];
  const run =
    onPath("pngquant") && onPath("oxipng")
      ? spawnSync("sh", args, { stdio: "inherit" })
      : spawnSync(
          "nix",
          [
            "shell",
            "--inputs-from",
            checkoutRoot,
            "nixpkgs#pngquant",
            "nixpkgs#oxipng",
            "--command",
            "sh",
            ...args,
          ],
          { stdio: "inherit" },
        );
  if (run.status !== 0) throw new Error("pngquant or oxipng failed");
}
