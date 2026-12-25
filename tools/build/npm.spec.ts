import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Ledger } from "./dist.ts";
import { cleanup, commit, folder, plugin, repo, write } from "./fixtures.ts";
import {
  absoluteLinks,
  type Files,
  missing,
  npmPackage,
  piSections,
  served,
  stage,
} from "./npm.ts";

afterEach(cleanup);

/** What `dist` holds of a plugin with both halves. */
const held = (over: Record<string, string> = {}): Files =>
  new Map(
    Object.entries({
      "package.json": JSON.stringify({
        name: "@nickolaj-jepsen/demo",
        version: "0.2.0",
        description: "Shows a demo.",
        license: "GPL-3.0-or-later",
        keywords: ["pi-package"],
        pi: { extensions: ["./pi/index.ts"] },
        peerDependencies: { "@earendil-works/pi-tui": "*", typebox: "*" },
      }),
      "README.md":
        '---\nrequires:\n  - "`git`"\n  - "the [other](../other/) plugin"\norder: 3\n---\n\nThe lead.\n\n## Use\n',
      "CHANGELOG.md":
        "# Changelog\n\n## [0.2.0] - 2026-12-01\n\n- Like [other](../other/README.md).\n",
      LICENSE: "the licence\n",
      "pi/index.ts":
        'import { Type } from "typebox";\nimport { Box } from "@earendil-works/pi-tui";\nimport { join } from "node:path";\n',
      "pi/ask.program.mjs": 'import { spawn } from "node:child_process";\n',
      ".claude-plugin/plugin.json": "{}",
      "register.js": "claude\n",
      "agy/plugin.json": "{}",
      ...over,
    }).map(([path, text]) => [path, Buffer.from(text)]),
  );
const text = (files: Files, path: string): string => files.get(path)!.toString("utf8");

describe("npmPackage", () => {
  it("holds the pi half alone, under the org's name and dist's version", () => {
    const pkg = npmPackage("demo", held());
    expect(pkg).toMatchObject({ name: "@fireproofed/pi-demo", version: "0.2.0" });
    expect([...pkg.files.keys()].sort()).toEqual([
      "CHANGELOG.md",
      "LICENSE",
      "README.md",
      "package.json",
      "pi/ask.program.mjs",
      "pi/index.ts",
    ]);
    expect(JSON.parse(text(pkg.files, "package.json"))).toEqual({
      name: "@fireproofed/pi-demo",
      version: "0.2.0",
      description: "Shows a demo.",
      keywords: ["pi-package"],
      license: "GPL-3.0-or-later",
      homepage: "https://nickolaj-jepsen.github.io/agents/plugins/demo/",
      repository: {
        type: "git",
        url: "git+https://github.com/nickolaj-jepsen/agents.git",
        directory: "plugins/demo",
      },
      bugs: "https://github.com/nickolaj-jepsen/agents/issues",
      type: "module",
      pi: { extensions: ["./pi/index.ts"] },
      peerDependencies: { "@earendil-works/pi-tui": "*", typebox: "*" },
      publishConfig: { access: "public" },
    });
  });

  it("gives the README a title, the install and the needs for its frontmatter, and links that work", () => {
    const { files } = npmPackage("demo", held());
    const readme = text(files, "README.md");
    expect(readme.startsWith("# pi-demo\n\nShows a demo.\n\n```bash\npi install npm:")).toBe(true);
    expect(readme).toContain("pi install npm:@fireproofed/pi-demo\n");
    expect(readme).toContain(
      "It needs:\n\n- `git`\n- the [other](https://nickolaj-jepsen.github.io/agents/plugins/other/) plugin\n",
    );
    expect(readme).toContain("installs it in Claude Code and Antigravity.");
    expect(readme).not.toContain("order: 3");
    expect(text(files, "CHANGELOG.md")).toContain(
      "[other](https://nickolaj-jepsen.github.io/agents/plugins/other/)",
    );
  });

  it("refuses a plugin with no pi half, and an import that nobody would install", () => {
    const claude = held();
    claude.delete("pi/index.ts");
    expect(() => npmPackage("demo", claude)).toThrow(/no pi half/);
    expect(() =>
      npmPackage("demo", held({ "pi/index.ts": 'import x from "chokidar/lib.js";\n' })),
    ).toThrow(/imports chokidar without a peerDependency/);
  });
});

describe("piSections", () => {
  it("drops a section headed by another host with all under it, and links to its page instead", () => {
    const body = [
      "Lead, and [more](#in-antigravity).",
      "## Use",
      "### Claude Code",
      "ctrl+q",
      "#### Its keys",
      "```md",
      "## pi",
      "```",
      "### pi",
      "alt+q",
      "### Claude Desktop and VS Code",
      "buttons",
      "## Not beside Claude Code's own line",
      "stays",
      "## In Antigravity",
      "a skill",
    ];
    expect(piSections(body.join("\n"), "https://page/")).toBe(
      [
        "Lead, and [more](https://page/#in-antigravity).",
        "## Use",
        "### pi",
        "alt+q",
        "## Not beside Claude Code's own line",
        "stays",
      ].join("\n"),
    );
  });
});

describe("absoluteLinks", () => {
  it("leaves code, anchors and absolute links alone", () => {
    const same = "`[a](../b/)` [c](#d) [e](https://f.example)\n```md\n[g](../h/)\n```";
    expect(absoluteLinks(same, "plugins/demo/README.md")).toBe(same);
  });

  it("sends a plugin to its page and any other path to the repo", () => {
    expect(
      absoluteLinks(
        "[`a`](../a/README.md#use) [b](../../packages/ui/README.md) [c](../../docs/)",
        "plugins/demo/README.md",
      ),
    ).toBe(
      "[`a`](https://nickolaj-jepsen.github.io/agents/plugins/a/#use) " +
        "[b](https://github.com/nickolaj-jepsen/agents/blob/main/packages/ui/README.md) " +
        "[c](https://github.com/nickolaj-jepsen/agents/tree/main/docs)",
    );
  });
});

describe("served", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("waits for all that an install can ask for, each of which npm serves on its own time", async () => {
    const full = "application/json";
    const short = "application/vnd.npm.install-v1+json";
    const up = new Set<string>();
    vi.stubGlobal("fetch", async (url: string, init: { headers?: { accept: string } }) => {
      const asked = init.headers?.accept ?? url.split("/").pop()!;
      return up.has(asked)
        ? Response.json({ versions: { "0.2.0": {} } })
        : new Response("", { status: 404 });
    });
    const ready = () => served("@fireproofed/pi-demo", "0.2.0");
    for (const next of [short, "pi-demo-0.2.0.tgz", full]) {
      expect(await ready()).toBe(false);
      up.add(next);
    }
    expect(await ready()).toBe(true);
    expect(await served("@fireproofed/pi-demo", "0.3.0")).toBe(false);
  });
});

describe("missing", () => {
  const has = (...versions: string[]) => ({ versions: new Set(versions), byCi: true });
  const released = (version: string): Ledger[string] => ({
    kind: "plugin",
    version,
    source: "abc",
    date: "2026-12-01",
  });
  /** A checkout with two plugins on npm and one that is not, each held by the same commit as on dist. */
  function world() {
    const root = repo();
    for (const name of ["demo", "other", "quiet"]) {
      plugin(root, name, "0.2.0", name === "quiet" ? {} : { npm: true });
      for (const [path, content] of held()) write(root, `${name}/${path}`, content.toString());
    }
    commit(root, "start");
    const ledger = { demo: released("0.2.0"), other: released("0.2.0"), quiet: released("0.2.0") };
    return { root, ledger };
  }

  it("makes the packages npm does not have at dist's version, from dist's bytes", async () => {
    const { root, ledger } = world();
    write(root, "demo/pi/index.ts", "// edited since the release\n");
    const { packages, problems } = await missing(root, "HEAD", ledger, async (name) =>
      name === "@fireproofed/pi-demo" ? has("0.1.0") : has("0.1.0", "0.2.0"),
    );
    expect(problems).toEqual([]);
    expect(packages.map((pkg) => pkg.name)).toEqual(["@fireproofed/pi-demo"]);
    expect(packages[0]!.files.get("pi/index.ts")).toEqual(held().get("pi/index.ts"));

    const out = folder();
    expect(stage(packages[0]!, out)).toBe("pi-demo");
    expect(readFileSync(join(out, "pi-demo/LICENSE"), "utf8")).toBe("the licence\n");
    expect(() => stage(packages[0]!, out)).toThrow(/not empty/);
  });

  it("names a package that is not on npm yet, and makes the others", async () => {
    const { root, ledger } = world();
    const { packages, problems } = await missing(root, "HEAD", ledger, async (name) =>
      name === "@fireproofed/pi-demo" ? undefined : has("0.1.0"),
    );
    expect(packages.map((pkg) => pkg.name)).toEqual(["@fireproofed/pi-other"]);
    expect(problems).toEqual([
      expect.stringMatching(
        /^@fireproofed\/pi-demo is not on npm: publish its first version with `pnpm npm-first demo`/,
      ),
    ]);
  });

  it("waits for a plugin's first release", async () => {
    const { root } = world();
    expect(await missing(root, "HEAD", {}, async () => undefined)).toEqual({
      packages: [],
      problems: [],
    });
  });
});
