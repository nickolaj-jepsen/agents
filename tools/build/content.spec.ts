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
import { dirname, join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { CATEGORIES, loadContent, repoRoot } from "./content.ts";
import { reindex } from "./fixtures.ts";
import { SEMVER, tierOf } from "./version.ts";

const content = loadContent();

/** A plugin's package.json, or nothing when the folder has none. */
function manifest(name: string): Record<string, any> {
  const file = join(repoRoot, "plugins", name, "package.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

/** The plugin folders the model lists: every one but an unreleased one (`"private": true`). */
function releasedPluginFolders(): string[] {
  return readdirSync(join(repoRoot, "plugins"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((name) => manifest(name).private !== true);
}

describe("content", () => {
  it("has a plugin for every released plugin folder, with a README", () => {
    expect(content.plugins.map((p) => p.name).sort()).toEqual(releasedPluginFolders().sort());
    for (const p of content.plugins) {
      expect(existsSync(join(repoRoot, p.path, "README.md"))).toBe(true);
      expect(p.harness.claude || p.harness.pi || p.harness.agy).toBe(true);
    }
  });

  it("does not read an app with neither a claude nor a pi half as a plugin", () => {
    // Herdr's UI and the site live in `apps/` and are not plugins: a plugin is a folder of
    // `plugins/` that declares a half, and nothing else is. Herdr's UI is also `"private": true`, so no page, row,
    // version or marketplace entry lists it.
    const root = checkout({
      "plugins/real/package.json": pkg("real"),
      "plugins/real/README.md": readme,
      "apps/window/package.json": JSON.stringify({
        name: "@nickolaj-jepsen/window",
        version: "0.1.0",
      }),
    });
    expect(loadContent(root).plugins.map((p) => p.name)).toEqual(["real"]);
  });

  it("gives every skill a summary and a known category", () => {
    const slugs = CATEGORIES.map((c) => c.slug);
    for (const s of content.skills) {
      expect(s.summary).not.toBe("");
      expect(slugs).toContain(s.category);
    }
    expect(content.categories.flatMap((c) => c.skills)).toHaveLength(content.skills.length);
  });

  it("keeps one version per plugin, in package.json alone", () => {
    const folders = readdirSync(join(repoRoot, "plugins"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
    expect(folders).toContain("answer");
    for (const name of folders) {
      const file = join(repoRoot, "plugins", name, "package.json");
      if (!existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, "utf8")) as {
        version?: unknown;
        claude?: { version?: unknown };
        pi?: unknown;
        agy?: unknown;
      };
      if (!pkg.claude && !pkg.pi && !pkg.agy) continue;
      expect(pkg.version, `${file}: \`version\` must be semver`).toMatch(SEMVER);
      expect(
        pkg.claude?.version,
        `${file}: remove \`version\` from \`claude\`; package.json's \`version\` is a plugin's only version`,
      ).toBeUndefined();
    }
  });

  // Unreleased plugins too: the loader only refuses a second copy in a plugin it lists.
  it("keeps one description per plugin, in package.json alone", () => {
    const folders = readdirSync(join(repoRoot, "plugins"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
    expect(folders).toContain("answer");
    for (const name of folders) {
      const file = join(repoRoot, "plugins", name, "package.json");
      if (!existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, "utf8")) as {
        description?: unknown;
        claude?: { description?: unknown };
        pi?: unknown;
        agy?: unknown;
      };
      if (!pkg.claude && !pkg.pi && !pkg.agy) continue;
      expect(pkg.description, `${file}: \`description\` is the plugin's one line`).toBeTypeOf(
        "string",
      );
      expect(
        pkg.claude?.description,
        `${file}: remove \`description\` from \`claude\`; the build writes package.json's into the manifest`,
      ).toBeUndefined();
      const readme = join(repoRoot, "plugins", name, "README.md");
      if (existsSync(readme))
        expect(
          readFileSync(readme, "utf8"),
          `${readme}: drop \`tagline\`; the one line is \`description\` in package.json`,
        ).not.toMatch(/^tagline:/m);
    }
  });

  it("refuses a README that still carries a tagline, and a plugin with no description", () => {
    const tagged = "---\ntagline: A plugin.\nrequires: []\norder: 1\n---\n\nText.\n";
    expect(() =>
      loadContent(
        checkout({ "plugins/real/package.json": pkg("real"), "plugins/real/README.md": tagged }),
      ),
    ).toThrow(/drop `tagline`/);
    expect(() =>
      loadContent(
        checkout({
          "plugins/real/package.json": pkg("real", { description: undefined }),
          "plugins/real/README.md": readme,
        }),
      ),
    ).toThrow(/`description` must be a non-empty string/);
  });

  // A skill without `metadata.version` fails in `loadSkills`, before this spec runs: one missing
  // string is the whole suite's error.
  it("carries one semver version on every plugin and skill", () => {
    for (const p of content.plugins) {
      expect(p.version, `${p.path}/package.json: \`version\``).toMatch(SEMVER);
    }
    for (const s of content.skills) {
      expect(s.version, `${s.path}/SKILL.md: \`metadata.version\``).toMatch(SEMVER);
    }
  });

  it("reads how finished a plugin or skill is from its version alone", () => {
    for (const item of [...content.plugins, ...content.skills])
      expect(item.tier, `${item.name} ${item.version}`).toBe(tierOf(item.version));
  });

  it("lists unfinished skills last in their own category", () => {
    for (const c of content.categories) {
      const flags = c.skills.map((s) => s.tier === "unfinished");
      expect(flags, c.slug).toEqual([...flags].sort((a, b) => Number(a) - Number(b)));
      for (const s of c.skills) expect(s.category).toBe(c.slug);
    }
  });

  it("gives every doc a title", () => {
    expect(content.docs.length).toBeGreaterThan(0);
    for (const d of content.docs) expect(d.title).not.toBe("");
  });

  it("keeps this checkout's unreleased skills out of the model", () => {
    const dir = join(repoRoot, "unreleased", "skills");
    const folders = existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name)
      : [];
    const listed = new Set(content.skills.map((s) => s.name));
    expect(
      folders.filter((name) => listed.has(name)),
      "a skill under unreleased/skills/ is not listed: move its folder into skills/ to release it",
    ).toEqual([]);
  });
});

const checkouts: string[] = [];
afterAll(() => {
  for (const root of checkouts) rmSync(root, { recursive: true, force: true });
});

/** A checkout holding only the sources `loadContent` reads, written from `files`. */
function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "agents-content-"));
  checkouts.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  reindex(root);
  return root;
}

const readme = "---\nrequires: []\norder: 1\n---\n\nText.\n";

const pkg = (name: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    name: `@nickolaj-jepsen/${name}`,
    version: "0.1.0",
    description: "A plugin.",
    claude: { name },
    ...extra,
  });

const skill = (name: string) =>
  [
    "---",
    `name: ${name}`,
    "description: A skill.",
    "metadata:",
    "  version: 0.1.0",
    "  summary: A skill.",
    "  category: utilities",
    "---",
    "",
    "Text.",
    "",
  ].join("\n");

describe("unreleased work", () => {
  it("drops a private plugin before it is read as one: no page, row or count", () => {
    const root = checkout({
      "plugins/open/package.json": pkg("open"),
      "plugins/open/README.md": readme,
      // Its README is not what a listed plugin needs: a private app is dropped before it is read.
      "plugins/hidden/package.json": pkg("hidden", { private: true }),
      "plugins/hidden/README.md": "not a plugin page\n",
    });
    expect(loadContent(root).plugins.map((p) => p.name)).toEqual(["open"]);
  });

  it("never reads a skill from unreleased/skills/", () => {
    const root = checkout({
      "skills/listed/SKILL.md": skill("listed"),
      "unreleased/skills/hidden/SKILL.md": skill("hidden"),
    });
    expect(loadContent(root).skills.map((s) => s.name)).toEqual(["listed"]);
  });
});

// A page shows the version and, beside it, the changelog when the plugin ships one: both are model
// fields, so a page needs no file system of its own. A small checkout says what the model carries.
describe("page fields", () => {
  let root = "";
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function checkout(files: Record<string, string>): string {
    root = mkdtempSync(join(tmpdir(), "agents-content-"));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    reindex(root);
    return root;
  }

  const PLUGIN: Record<string, string> = {
    "plugins/demo/package.json": JSON.stringify({
      name: "demo",
      version: "1.2.3",
      description: "A demo plugin.",
      pi: { extensions: ["./src/pi.ts"] },
    }),
    "plugins/demo/README.md": [
      "---",
      "requires: []",
      "order: 1",
      "---",
      "",
      "The demo's page.",
      "",
    ].join("\n"),
  };

  const SKILL: Record<string, string> = {
    "skills/demo/SKILL.md": [
      "---",
      "name: demo",
      "description: A demo skill",
      "metadata:",
      "  category: utilities",
      "  summary: A demo skill",
      "  version: 1.2.3",
      "---",
      "",
      "# demo",
      "",
    ].join("\n"),
  };

  it("links a plugin's CHANGELOG.md when it has one", () => {
    const content = loadContent(
      checkout({ ...PLUGIN, "plugins/demo/CHANGELOG.md": "# Changelog\n" }),
    );
    expect(content.plugins[0]?.changelog).toBe("plugins/demo/CHANGELOG.md");
  });

  it("has no changelog to link for a plugin without the file", () => {
    const content = loadContent(checkout(PLUGIN));
    expect(content.plugins[0]?.changelog).toBeUndefined();
    expect(content.plugins[0]?.changes).toEqual([]);
  });

  // A page names the licence a unit is under: the repo's, unless the unit's folder carries one.
  it("puts a unit under the repo's licence, and a skill with its own under that", () => {
    const content = loadContent(
      checkout({
        ...PLUGIN,
        ...SKILL,
        "package.json": JSON.stringify({ license: "GPL-3.0-or-later" }),
        LICENSE: "GNU GENERAL PUBLIC LICENSE\n",
        "skills/borrowed/SKILL.md": SKILL["skills/demo/SKILL.md"]!.replace(
          "name: demo",
          "name: borrowed",
        ),
        "skills/borrowed/LICENSE": "MIT License\n\nCopyright (c) someone\n",
      }),
    );
    const repo = { id: "GPL-3.0-or-later", file: "LICENSE" };
    expect(content.meta.license).toEqual(repo);
    expect(content.plugins[0]?.license).toEqual(repo);
    expect(content.skills.map((s) => [s.name, s.license])).toEqual([
      ["borrowed", { id: "MIT", file: "skills/borrowed/LICENSE" }],
      ["demo", repo],
    ]);
    // The licence is one of a borrowed skill's files: it is installed with it.
    expect(content.skills[0]?.files).toEqual(["LICENSE"]);
  });

  it("names no licence in a checkout that states none", () => {
    const content = loadContent(checkout({ ...PLUGIN, ...SKILL }));
    expect(content.meta.license).toBeUndefined();
    expect(content.plugins[0]?.license).toBeUndefined();
    expect(content.skills[0]?.license).toBeUndefined();
  });

  // A page prints what changed, so the model carries the sections and no page parses a file.
  it("carries a changelog's sections, newest first", () => {
    const log = [
      "# Changelog",
      "",
      "## [Unreleased]",
      "",
      "- Not out yet.",
      "",
      "## [1.2.3] - 2026-11-30",
      "",
      "- **Breaking:** it moved.",
      "",
    ].join("\n");
    const content = loadContent(
      checkout({
        ...PLUGIN,
        ...SKILL,
        "plugins/demo/CHANGELOG.md": log,
        "skills/demo/CHANGELOG.md": log,
      }),
    );
    const sections = [
      { name: "Unreleased", body: "- Not out yet." },
      { name: "1.2.3", date: "2026-11-30", body: "- **Breaking:** it moved." },
    ];
    expect(content.plugins[0]?.changes).toEqual(sections);
    expect(content.skills[0]?.changes).toEqual(sections);
  });

  it("says how finished a plugin and a skill are from the version alone", () => {
    const at = (version: string) =>
      loadContent(
        checkout({
          "plugins/demo/package.json": PLUGIN["plugins/demo/package.json"]!.replace(
            "1.2.3",
            version,
          ),
          "plugins/demo/README.md": PLUGIN["plugins/demo/README.md"]!,
          "skills/demo/SKILL.md": SKILL["skills/demo/SKILL.md"]!.replace("1.2.3", version),
        }),
      );
    for (const [version, tier] of [
      ["0.0.4", "unfinished"],
      ["0.3.0", "pre-release"],
      ["1.2.3", "release"],
    ] as const) {
      const content = at(version);
      expect(content.plugins[0]?.tier, version).toBe(tier);
      expect(content.skills[0]?.tier, version).toBe(tier);
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses the status flag the version replaced, on a plugin and on a skill", () => {
    const flagged = PLUGIN["plugins/demo/README.md"]!.replace(
      "order: 1",
      "order: 1\nstatus: in-progress",
    );
    expect(() => loadContent(checkout({ ...PLUGIN, "plugins/demo/README.md": flagged }))).toThrow(
      /drop `status`/,
    );
    rmSync(root, { recursive: true, force: true });
    const skill = SKILL["skills/demo/SKILL.md"]!.replace(
      "  version: 1.2.3",
      "  version: 1.2.3\n  status: in-progress",
    );
    expect(() => loadContent(checkout({ "skills/demo/SKILL.md": skill }))).toThrow(
      /drop `metadata.status`/,
    );
  });

  it("offers a skill install at its release tag", () => {
    const content = loadContent(checkout(SKILL));
    expect(content.skills[0]?.pinnedInstall).toBe(
      "npx skills add 'nickolaj-jepsen/agents#demo--v1.2.3@demo'",
    );
  });

  it("installs a skill and a pi package from the dist branch, where the released versions are", () => {
    const content = loadContent(checkout({ ...PLUGIN, ...SKILL }));
    expect(content.skills[0]?.install).toEqual([
      "npx skills add 'nickolaj-jepsen/agents#dist@demo'",
    ]);
    // One folder for every install, cloned the first time and pulled after that.
    expect(content.plugins[0]?.install.pi).toBe(
      "git clone --branch dist https://github.com/nickolaj-jepsen/agents ~/.nickolaj-agents || git -C ~/.nickolaj-agents pull && pi install ~/.nickolaj-agents/demo",
    );
  });

  it("installs a Claude Code or Antigravity half in one command, with nothing to add or clone first", () => {
    const file = "plugins/demo/package.json";
    const pkg = JSON.parse(PLUGIN[file]!) as object;
    const content = loadContent(
      checkout({ ...PLUGIN, [file]: JSON.stringify({ ...pkg, claude: {}, agy: {} }) }),
    );
    expect(content.plugins[0]?.install).toMatchObject({
      claude: "claude plugin install demo --marketplace nickolaj-jepsen/agents",
      agy: "agy plugin install https://github.com/nickolaj-jepsen/agents/tree/dist/demo/agy",
    });
  });

  it("installs a bundle, and every skill, with Claude Code or the skills CLI", () => {
    const bundle = "---\ntitle: Set\ntagline: A set.\nskills: [demo]\n---\n";
    const content = loadContent(checkout({ ...SKILL, "bundles/set/README.md": bundle }));
    expect(content.bundles[0]?.install).toEqual({
      claude: "claude plugin install set --marketplace nickolaj-jepsen/agents",
      skills: "npx skills add 'nickolaj-jepsen/agents/bundles/set#dist'",
    });
    expect(content.meta.everySkill).toEqual({
      claude: "claude plugin install skills --marketplace nickolaj-jepsen/agents",
      skills: "npx skills add 'nickolaj-jepsen/agents#dist'",
    });
  });

  it("installs a pi half from npm once it is there", () => {
    const file = "plugins/demo/package.json";
    const pkg = JSON.parse(PLUGIN[file]!) as object;
    const content = loadContent(
      checkout({ ...PLUGIN, [file]: JSON.stringify({ ...pkg, npm: true }) }),
    );
    expect(content.plugins[0]?.npm).toBe("@fireproofed/pi-demo");
    expect(content.plugins[0]?.install.pi).toBe("pi install npm:@fireproofed/pi-demo");
  });

  it("links a skill's changelog and keeps it out of the files the skill installs", () => {
    const content = loadContent(
      checkout({
        ...SKILL,
        "skills/demo/CHANGELOG.md": "# Changelog\n",
        "skills/demo/ref.md": "x\n",
      }),
    );
    expect(content.skills[0]?.changelog).toBe("skills/demo/CHANGELOG.md");
    expect(content.skills[0]?.files).toEqual(["ref.md"]);
  });
});
