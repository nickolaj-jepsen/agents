import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git, rootOf } from "./git.ts";
import { brokenGuideLinks, brokenLinks, headingIds, linkTargets, slug } from "./links.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A throwaway checkout holding `files`, as git sees it (new files count as tracked). */
function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "links-"));
  dirs.push(root);
  git(root, ["init", "-q"]);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

describe("heading ids", () => {
  it("follows the site's slug rule", () => {
    expect(slug("Write the plugin's README")).toBe("write-the-plugins-readme");
    expect(slug("Build, publish and use the plugins with nix")).toBe(
      "build-publish-and-use-the-plugins-with-nix",
    );
    expect(slug("The `pnpm drive` [verbs](x.md)")).toBe("the-pnpm-drive-verbs");
  });
  it("numbers a repeated heading and skips fenced code", () => {
    const ids = headingIds("# A\n\n## Use\n\n```\n# not one\n```\n\n## Use\n");
    expect([...ids]).toEqual(["a", "use", "use-1"]);
  });
  it("reads links outside code only", () => {
    expect(linkTargets("[a](x.md#y) `[b](no.md)`\n```\n[c](no.md)\n```\n[d]: z.md")).toEqual([
      "x.md#y",
      "z.md",
    ]);
  });
});

describe("guide links", () => {
  it("passes links that resolve to a file and a heading", () => {
    const root = checkout({
      "AGENTS.md": "# Agents\n\nSee [guide](docs/a.md#the-part) and [up](#agents).\n",
      "docs/a.md": "# A\n\n## The part\n\nBack to [root](../AGENTS.md#agents) and [b](b.md).\n",
      "docs/b.md": "# B\n",
    });
    expect(brokenGuideLinks(root)).toEqual([]);
  });

  it("fails a link to a file that does not exist", () => {
    const root = checkout({ "docs/a.md": "# A\n\nSee [b](missing.md).\n" });
    expect(brokenLinks(root, "docs/a.md")).toEqual([
      { file: "docs/a.md", target: "missing.md", why: "no file docs/missing.md" },
    ]);
    expect(brokenGuideLinks(root)).toHaveLength(1);
  });

  it("fails a fragment that names no heading", () => {
    const root = checkout({
      "docs/a.md": "# A\n\nSee [b](b.md#nowhere) and [here](#gone).\n",
      "docs/b.md": "# B\n\n## Somewhere\n",
    });
    expect(brokenGuideLinks(root).map((b) => b.why)).toEqual([
      "no heading #nowhere in docs/b.md",
      "no heading #gone in docs/a.md",
    ]);
  });

  it("reports a malformed % escape instead of throwing", () => {
    const root = checkout({ "docs/a.md": "# A\n\nSee [x](a%zz) and [y](#%zz).\n" });
    expect(brokenLinks(root, "docs/a.md")).toEqual([
      { file: "docs/a.md", target: "a%zz", why: "malformed % escape" },
      { file: "docs/a.md", target: "#%zz", why: "malformed % escape" },
    ]);
  });

  it("reports a Markdown file that is a symlink to a folder or to nothing", () => {
    const root = checkout({
      "docs/a.md": "# A\n\n[d](dir.md#x) [m](gone.md#x)\n",
      "docs/real/x": "",
    });
    symlinkSync("real", join(root, "docs/dir.md"));
    symlinkSync("nowhere", join(root, "docs/gone.md"));
    symlinkSync("real", join(root, "docs/b.md"));
    expect(() => brokenGuideLinks(root)).not.toThrow();
    const found = brokenGuideLinks(root);
    expect(found.map((b) => b.why)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^cannot read docs\/b\.md/),
        "no file docs/gone.md",
      ]),
    );
  });

  it("checks other Markdown only where it links into docs/", () => {
    const root = checkout({
      "docs/a.md": "# A\n\n## Real\n",
      "plugins/p/README.md": "# P\n\n[x](../../docs/a.md#real) [y](gone.md)\n",
      "skills/s/SKILL.md": "# S\n\n[z](../../docs/a.md#fake)\n",
    });
    expect(brokenGuideLinks(root)).toEqual([
      {
        file: "skills/s/SKILL.md",
        target: "../../docs/a.md#fake",
        why: "no heading #fake in docs/a.md",
      },
    ]);
  });
});

describe("the repository's guides", () => {
  it("link only to files and headings that exist", () => {
    expect(brokenGuideLinks(rootOf(import.meta.dirname))).toEqual([]);
  });
});
