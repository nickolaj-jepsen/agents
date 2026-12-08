// The marketplace against sources written here, with the expected file spelled out by hand: a
// released Claude plugin and a bundle are listed, a private plugin, a pi-only plugin, a command and
// a skill are not, and a stale file fails.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkMarketplace, renderMarketplace } from "./marketplace.ts";
import { scanProducts } from "./products.ts";

const made: string[] = [];
afterEach(() => {
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true });
});

function write(root: string, file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

const manifest = (parent: string) => (root: string, name: string, pkg: Record<string, unknown>) =>
  write(root, `${parent}/${name}/package.json`, JSON.stringify({ name: `@scope/${name}`, ...pkg }));
const plugin = manifest("plugins");
const app = manifest("apps");

function checkout(): string {
  const root = mkdtempSync(join(tmpdir(), "marketplace-spec-"));
  made.push(root);
  plugin(root, "open", { claude: {}, pi: {} });
  plugin(root, "hidden", { claude: {}, private: true });
  plugin(root, "pi-only", { pi: {} });
  app(root, "tool", { bin: { tool: "./dist/tool.js" } });
  write(root, "skills/plan/SKILL.md", "---\nname: plan\n---\n");
  write(root, "bundles/set/README.md", "---\ntitle: Set\n---\n");
  return root;
}

const entry = (name: string, path = name) => ({
  name,
  source: { source: "git-subdir", url: "nickolaj-jepsen/agents", path, ref: "dist" },
});

/** The file for `checkout()`: the header, `skills`, the open plugin, the set bundle. */
const EXPECTED =
  JSON.stringify(
    {
      $schema: "https://anthropic.com/claude-code/marketplace.schema.json",
      name: "nickolaj-jepsen",
      owner: { name: "Nickolaj Jepsen" },
      metadata: { description: "Agent skills and Claude Code mods from nickolaj-jepsen/agents" },
      plugins: [
        {
          name: "skills",
          description: "Agent skills from nickolaj-jepsen/agents",
          source: entry("skills").source,
        },
        entry("open"),
        entry("set", "bundles/set"),
      ],
    },
    null,
    2,
  ) + "\n";

describe("the marketplace", () => {
  it("lists the skills entry, each released Claude plugin and each bundle, and nothing private", () => {
    expect(renderMarketplace(scanProducts(checkout()).products)).toBe(EXPECTED);
  });

  it("passes the file the sources make", () => {
    const root = checkout();
    write(root, ".claude-plugin/marketplace.json", EXPECTED);
    expect(checkMarketplace(root)).toEqual([]);
  });

  it("names a plugin listed that is private, a new plugin and a new bundle not listed", () => {
    const root = checkout();
    write(
      root,
      ".claude-plugin/marketplace.json",
      EXPECTED.replace('"name": "open"', '"name": "hidden"'),
    );
    plugin(root, "fresh", { claude: {} });
    write(root, "bundles/extra/README.md", "---\ntitle: Extra\n---\n");
    expect(checkMarketplace(root)).toEqual([
      ".claude-plugin/marketplace.json: `fresh` is not listed",
      ".claude-plugin/marketplace.json: `open` is not listed",
      ".claude-plugin/marketplace.json: `extra` is not listed",
      ".claude-plugin/marketplace.json: `hidden` is listed, and is no released Claude plugin or bundle",
      ".claude-plugin/marketplace.json is not what the generator writes. Run `pnpm turbo run products` and commit it.",
    ]);
  });

  it("fails when the file is missing, and when a source is malformed", () => {
    const root = checkout();
    expect(checkMarketplace(root)).toEqual([".claude-plugin/marketplace.json is missing"]);
    write(root, "plugins/open/package.json", "{");
    expect(checkMarketplace(root)).toEqual([
      expect.stringMatching(/^plugins\/open\/package\.json: not JSON/),
    ]);
  });

  it("passes the repo's own file", () => {
    expect(checkMarketplace()).toEqual([]);
  });
});
