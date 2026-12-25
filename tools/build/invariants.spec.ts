// Cross-file checks that belong to no one package. The kit's own are in its specs:
// `packages/ui/catalog/src/model.spec.ts` (COMPONENTS.md and the kit index in AGENTS.md match the
// manifests); `content.spec.ts` holds that every plugin has a README; `marketplace.spec.ts` holds
// `.claude-plugin/marketplace.json`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readBundles } from "./bundles.ts";
import { checkChangelog } from "./changelog.ts";
import { lineProblems, loadContent, repoRoot } from "./content.ts";
import { planRelease } from "./plan.ts";
import { readProducts } from "./products.ts";
import { checkReadme } from "./readme.ts";
import { releasedUnits } from "./units.ts";

describe("versions and changelogs", () => {
  const units = releasedUnits(repoRoot);

  it("keeps a changelog beside every released plugin and skill, its newest section the unit's version", () => {
    const wrong = units.flatMap((unit) => {
      const file = join(repoRoot, unit.changelog);
      if (!existsSync(file))
        return [`${unit.changelog}: missing; start it with \`## [Unreleased]\` over the version`];
      return checkChangelog(readFileSync(file, "utf8"), unit.version).map(
        (problem) => `${unit.changelog}: ${problem}`,
      );
    });
    expect(wrong.join("\n")).toBe("");
  });

  it("resolves every bundle, and every skill's uses", () => {
    expect(readBundles(repoRoot).problems.join("\n")).toBe("");
  });

  it("could publish every unit as it stands: plain versions, one name each, notes for each", () => {
    // The cutover plan compares against nothing, so it holds only what the checkout itself decides.
    expect(planRelease(repoRoot, undefined).problems.join("\n")).toBe("");
  });
});

// A plugin's source imports the workspace, and `private` is taken: it means unreleased (units.ts).
describe("plugin sources", () => {
  it("refuse to be published to npm, which takes the built package (npm.ts)", () => {
    const open = Object.keys(readProducts(repoRoot).plugins).filter((name) => {
      const file = join(repoRoot, `plugins/${name}/package.json`);
      const pkg = JSON.parse(readFileSync(file, "utf8")) as { scripts?: Record<string, string> };
      return !pkg.scripts?.prepublishOnly?.endsWith("exit 1");
    });
    expect(open, "copy `scripts.prepublishOnly` from another plugin's package.json").toEqual([]);
  });
});

// The one-liners are read side by side on the home page, and in a plugin list.
describe("one-liners", () => {
  it("are one capitalised sentence each, short enough for a tile (see the developer guide)", () => {
    const content = loadContent(repoRoot);
    const lines = [
      ...content.plugins.map((p) => [`${p.path}/package.json description`, p.tagline] as const),
      ...content.skills.map((s) => [`${s.path}/SKILL.md metadata.summary`, s.summary] as const),
      ...content.bundles.map((b) => [`${b.path}/README.md tagline`, b.tagline] as const),
      ...content.roam.map((r) => [`${r.path}/plugin.json description`, r.tagline] as const),
    ];
    const wrong = lines.flatMap(([where, line]) =>
      lineProblems(line).map((problem) => `${where} ${problem}: ${line}`),
    );
    expect(wrong.join("\n")).toBe("");
  });

  it("names what is wrong with a line", () => {
    expect(lineProblems("Moves a pi session into a git worktree and back.")).toEqual([]);
    expect(lineProblems("moves a session")).toEqual([
      "must open with a capital letter",
      "must end with a period",
    ]);
    expect(lineProblems(`A${"b".repeat(100)}.`)).toEqual(["is 102 characters; 100 is the most"]);
  });
});

describe("README.md", () => {
  it("is the generator's output: run `pnpm turbo run readme` after editing a plugin or skill README, docs/_intro.md or docs/_install.md", () => {
    expect(checkReadme().join("\n")).toBe("");
  });
});
