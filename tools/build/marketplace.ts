// `.claude-plugin/marketplace.json`, what Claude Code reads to list the plugins: written from the
// discovery index's facts and the constants below, and checked against the sources, not the index.
// A released plugin with a Claude half is listed from the `dist` branch's `<name>/` folder, a bundle
// from `bundles/<name>/`, and `skills` is the folder of every released skill; a private plugin is on
// no list. `pnpm turbo run products` writes it with the index; `--check` fails when it is stale.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Products, repoRoot, scanProducts } from "./products.ts";

export const MARKETPLACE_FILE = ".claude-plugin/marketplace.json";

type Source = { source: "git-subdir"; url: string; path: string; ref: "dist" };
const source = (path: string): Source => ({
  source: "git-subdir",
  url: "nickolaj-jepsen/agents",
  path,
  ref: "dist",
});

/** What the marketplace is called, who owns it and what it says of itself. */
const HEADER = {
  $schema: "https://anthropic.com/claude-code/marketplace.schema.json",
  name: "nickolaj-jepsen",
  owner: { name: "Nickolaj Jepsen" },
  metadata: { description: "Agent skills and Claude Code mods from nickolaj-jepsen/agents" },
};

/** The marketplace a set of discovery facts makes: `skills`, then the plugins, then the bundles. */
export function renderMarketplace(p: Products): string {
  const plugins = [
    {
      name: "skills",
      description: "Agent skills from nickolaj-jepsen/agents",
      source: source("skills"),
    },
    ...Object.entries(p.plugins)
      .filter(([, facts]) => facts.claude && !facts.private)
      .map(([name]) => ({ name, source: source(name) })),
    ...Object.keys(p.bundles).map((name) => ({ name, source: source(`bundles/${name}`) })),
  ];
  return JSON.stringify({ ...HEADER, plugins }, null, 2) + "\n";
}

/**
 * What is wrong with the marketplace file: empty when it is what the sources make. It compares with
 * a fresh scan of the sources, so a stale index cannot make a stale marketplace look right.
 */
export function checkMarketplace(root: string = repoRoot): string[] {
  const { products, problems } = scanProducts(root);
  if (problems.length) return problems;
  const file = join(root, MARKETPLACE_FILE);
  if (!existsSync(file)) return [`${MARKETPLACE_FILE} is missing`];
  const text = readFileSync(file, "utf8");
  const want = renderMarketplace(products);
  if (text === want) return [];
  const names = (t: string): string[] => {
    try {
      return (JSON.parse(t).plugins as { name: string }[]).map((e) => e.name);
    } catch {
      return [];
    }
  };
  const have = new Set(names(text));
  const wanted = new Set(names(want));
  return [
    ...[...wanted]
      .filter((n) => !have.has(n))
      .map((n) => `${MARKETPLACE_FILE}: \`${n}\` is not listed`),
    ...[...have]
      .filter((n) => !wanted.has(n))
      .map(
        (n) =>
          `${MARKETPLACE_FILE}: \`${n}\` is listed, and is no released Claude plugin or bundle`,
      ),
    `${MARKETPLACE_FILE} is not what the generator writes. Run \`pnpm turbo run products\` and commit it.`,
  ];
}

if (import.meta.main) {
  if (process.argv.includes("--check")) {
    const problems = checkMarketplace();
    if (problems.length) {
      console.error(problems.join("\n"));
      process.exit(1);
    }
  } else {
    const { products, problems } = scanProducts(repoRoot);
    if (problems.length) {
      console.error(problems.join("\n"));
      process.exit(1);
    }
    writeFileSync(join(repoRoot, MARKETPLACE_FILE), renderMarketplace(products));
  }
}
