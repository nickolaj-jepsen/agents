// Cross-file checks that belong to no one package. The kit's own are in its specs:
// `packages/ui/catalog/src/model.spec.ts` (COMPONENTS.md and the kit index in AGENTS.md match the
// manifests); `content.spec.ts` holds that every plugin has a README.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readBundles } from "./bundles.ts";
import { checkChangelog } from "./changelog.ts";
import { lineProblems, loadContent, repoRoot } from "./content.ts";
import { planRelease } from "./plan.ts";
import { checkReadme } from "./readme.ts";
import { releasedUnits } from "./units.ts";

type Entry = { name: string; source: string | Record<string, string> };
/** A plugin folder's facts: whether it has a Claude half, and whether it is unreleased. */
type App = { name: string; claude: boolean; private: boolean };

/** Every plugin folder, read from its package.json. */
function plugins(root: string): App[] {
  return readdirSync(join(root, "plugins"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => {
      const file = join(root, "plugins", e.name, "package.json");
      const pkg = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
      return { name: e.name, claude: "claude" in pkg, private: pkg.private === true };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** An app's entry on the `dist` branch: a `git-subdir` there, one folder per plugin. */
const fromDist = (name: string) => ({
  source: "git-subdir",
  url: "nickolaj-jepsen/agents",
  path: name,
  ref: "dist",
});

/** The `skills` plugin's entry: the folder of released skills on the `dist` branch. */
const SKILLS_ENTRY = {
  source: "git-subdir",
  url: "nickolaj-jepsen/agents",
  path: "skills",
  ref: "dist",
};

/** A bundle's entry: its folder under `bundles/` on the `dist` branch. */
const bundleEntry = (name: string) => ({ ...fromDist(name), path: `bundles/${name}` });

/** The bundles a checkout defines, by name. */
const bundleNames = (root: string): string[] =>
  existsSync(join(root, "bundles"))
    ? readdirSync(join(root, "bundles"), { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : [];

function entries(root: string): Entry[] {
  const file = join(root, ".claude-plugin/marketplace.json");
  return (JSON.parse(readFileSync(file, "utf8")) as { plugins: Entry[] }).plugins;
}

/**
 * What a marketplace's plugin list gets wrong: a released Claude half that is not listed from the
 * `dist` branch's `<name>/` folder, an unreleased one (`"private": true`) that is listed, a bundle
 * not listed from `bundles/<name>/`, or an entry that is neither a Claude half nor a bundle.
 */
function problems(root: string): { missing: string[]; unreleased: string[]; stray: string[] } {
  // `skills` is the other entry: dist's `skills/` folder, which lists no skill by name.
  const published = entries(root).filter((p) => p.name !== "skills");
  const listed = new Map(published.map((p) => [p.name, p.source]));
  const facts = plugins(root);
  const bundles = bundleNames(root);
  return {
    missing: [
      ...facts
        .filter((a) => a.claude && !a.private)
        .map((a) => a.name)
        .filter((name) => JSON.stringify(listed.get(name)) !== JSON.stringify(fromDist(name))),
      ...bundles.filter(
        (name) => JSON.stringify(listed.get(name)) !== JSON.stringify(bundleEntry(name)),
      ),
    ],
    unreleased: facts
      .filter((a) => a.private)
      .map((a) => a.name)
      .filter((name) => listed.has(name)),
    stray: published
      .filter((p) => !facts.some((a) => a.name === p.name && a.claude) && !bundles.includes(p.name))
      .map((p) => p.name),
  };
}

/** A checkout with plugins and a marketplace: `listings` are the entries published, `folders` the plugins. */
function checkout(listings: string[], folders: { name: string; pkg: Record<string, unknown> }[]) {
  const root = mkdtempSync(join(tmpdir(), "agents-marketplace-"));
  for (const { name, pkg } of folders) {
    mkdirSync(join(root, "plugins", name), { recursive: true });
    writeFileSync(join(root, "plugins", name, "package.json"), JSON.stringify(pkg));
  }
  mkdirSync(join(root, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(root, ".claude-plugin/marketplace.json"),
    JSON.stringify({
      plugins: [
        { name: "skills", source: SKILLS_ENTRY },
        ...listings.map((name) => ({ name, source: fromDist(name) })),
      ],
    }),
  );
  return root;
}

describe(".claude-plugin/marketplace.json", () => {
  const file = join(repoRoot, ".claude-plugin/marketplace.json");
  const { plugins: all } = JSON.parse(readFileSync(file, "utf8")) as { plugins: Entry[] };

  it("lists every released plugin that has a Claude half, from the dist branch's <name>/ folder", () => {
    const { missing } = problems(repoRoot);
    expect(
      missing,
      `.claude-plugin/marketplace.json does not list ${missing.join(", ")}: it is generated, so run \`pnpm turbo run products\` and commit it`,
    ).toEqual([]);
  });

  it("lists no unreleased plugin", () => {
    const { unreleased } = problems(repoRoot);
    expect(
      unreleased,
      `.claude-plugin/marketplace.json lists ${unreleased.join(", ")}, which set "private": true in plugins/<name>/package.json: run \`pnpm turbo run products\` and commit it`,
    ).toEqual([]);
  });

  it("lists only plugins that have a Claude half", () => {
    const { stray } = problems(repoRoot);
    expect(
      stray,
      `.claude-plugin/marketplace.json lists ${stray.join(", ")}, which has no \`claude\` field in plugins/<name>/package.json: run \`pnpm turbo run products\` and commit it`,
    ).toEqual([]);
  });

  it("lists each plugin once", () => {
    const names = all.map((p) => p.name);
    const twice = names.filter((name, i) => names.indexOf(name) !== i);
    expect(
      twice,
      "an entry of .claude-plugin/marketplace.json is repeated: run `pnpm turbo run products`",
    ).toEqual([]);
  });

  it("keeps the skills entry, sourced from the dist branch's skills/ folder", () => {
    // Not `./`: main holds every skill as it was last edited, dist the versions that were released.
    expect(
      all.find((p) => p.name === "skills")?.source,
      `.claude-plugin/marketplace.json lacks the skills entry ${JSON.stringify(SKILLS_ENTRY)}: run \`pnpm turbo run products\` and commit it`,
    ).toEqual(SKILLS_ENTRY);
  });
});

describe("the marketplace rule", () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  it("fails for an unreleased plugin listed and for a released one missing", () => {
    const root = checkout(
      ["hidden"],
      [
        { name: "open", pkg: { claude: {} } },
        { name: "hidden", pkg: { claude: {}, private: true } },
      ],
    );
    roots.push(root);
    expect(problems(root).missing, "a released Claude half must be listed").toEqual(["open"]);
    expect(problems(root).unreleased, "an unreleased plugin must not be listed").toEqual([
      "hidden",
    ]);
  });
});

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

// The one-liners are read side by side on the home page, and in a plugin list.
describe("one-liners", () => {
  it("are one capitalised sentence each, short enough for a tile (see the developer guide)", () => {
    const content = loadContent(repoRoot);
    const lines = [
      ...content.plugins.map((p) => [`${p.path}/package.json description`, p.tagline] as const),
      ...content.skills.map((s) => [`${s.path}/SKILL.md metadata.summary`, s.summary] as const),
      ...content.bundles.map((b) => [`${b.path}/README.md tagline`, b.tagline] as const),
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
  it("is the generator's output: run `pnpm turbo run build` after editing a plugin or skill README, docs/_intro.md or docs/_install.md", () => {
    expect(checkReadme().join("\n")).toBe("");
  });
});
