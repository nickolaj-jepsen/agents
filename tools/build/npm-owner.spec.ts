import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { notesOf, sectionOf } from "./changelog.ts";
import type { Ledger } from "./dist.ts";
import { cleanup, commit, folder, plugin, repo, write } from "./fixtures.ts";
import {
  firstVersions,
  mark,
  type Npm,
  publishFirst,
  toTrust,
  trust,
  waitsForTrust,
} from "./npm-owner.ts";
import type { Published } from "./npm.ts";

afterEach(cleanup);

/** A checkout whose HEAD is also `dist`: each plugin at its version, released. */
function world(versions: Record<string, string>, npm: string[] = []) {
  const root = repo();
  const ledger: Ledger = {};
  for (const [name, version] of Object.entries(versions)) {
    plugin(root, name, version, npm.includes(name) ? { npm: true } : {});
    ledger[name] = { kind: "plugin", version, source: "abc", date: "2026-12-01" };
    const files = {
      "package.json": JSON.stringify({ version, description: "A demo.", pi: {} }),
      "README.md": "---\norder: 1\n---\n\nThe lead.\n",
      "CHANGELOG.md": "# Changelog\n",
      LICENSE: "the licence\n",
      "pi/index.ts": name === "undeclared" ? 'import "chokidar";\n' : "export {};\n",
    };
    for (const [path, text] of Object.entries(files)) write(root, `${name}/${path}`, text);
  }
  if (versions.held) plugin(root, "held", versions.held, { npm: false });
  commit(root, "start");
  return { root, ledger };
}

const have = (versions: string[], byCi = false): Published => ({
  versions: new Set(versions),
  byCi,
});

/** npm as a person's terminal has it: what it was asked, and what it then serves. */
function fakeNpm(refuse: (args: string[]) => boolean = () => false) {
  const ran: string[] = [];
  const up = new Set<string>();
  const said: string[] = [];
  const npm: Npm = {
    has: async () => undefined,
    served: async (name) => up.has(name),
    run: (args) => {
      const folder = args[0] === "publish" ? args[1]! : undefined;
      const name = folder ? `@fireproofed/${folder.split("/").pop()}` : args.at(-1)!;
      ran.push(folder ? `publish ${name}` : args.join(" "));
      if (refuse(args)) return false;
      if (folder) {
        expect(existsSync(join(folder, "pi/index.ts"))).toBe(true);
        up.add(name);
      }
      return true;
    },
    pause: async () => {},
    say: (line) => said.push(line),
  };
  return { npm, ran, up, said };
}

const manifest = (root: string, name: string) =>
  JSON.parse(readFileSync(join(root, `plugins/${name}/package.json`), "utf8"));
const notes = (root: string, name: string) =>
  notesOf(
    sectionOf(readFileSync(join(root, `plugins/${name}/CHANGELOG.md`), "utf8"), "Unreleased"),
  );

describe("firstVersions", () => {
  it("names every plugin that cannot go to npm, and why, before any is published", async () => {
    const { root, ledger } = world({
      fine: "0.1.0",
      early: "0.0.9",
      undeclared: "0.2.0",
      held: "0.3.0",
    });
    const asked = firstVersions(
      root,
      "HEAD",
      ledger,
      ["fine", "early", "undeclared", "held", "nope"],
      async () => undefined,
    );
    await expect(asked).rejects.toThrow(
      [
        "early 0.0.9: unfinished; npm is for 0.1.0 and up",
        "undeclared 0.2.0: imports chokidar without a peerDependency; it needs a release that declares it",
        'held: `"npm": false` in its package.json; docs/releases.md says what it waits for',
        "nope: no such plugin",
      ].join("\n"),
    );
  });
});

describe("publishFirst", () => {
  const start = async (names: string[]) => {
    const { root, ledger } = world(Object.fromEntries(names.map((name) => [name, "0.2.0"])));
    return {
      root,
      ledger,
      first: await firstVersions(root, "HEAD", ledger, names, async () => undefined),
    };
  };

  it("publishes each, takes tokens away while npm asks nothing, and marks them", async () => {
    const { root, first } = await start(["a", "b"]);
    const { npm, ran } = fakeNpm();
    expect(await publishFirst(root, folder(), first, npm)).toEqual([]);
    expect(ran).toEqual([
      "publish @fireproofed/pi-a",
      "publish @fireproofed/pi-b",
      "access set mfa=publish @fireproofed/pi-a",
      "access set mfa=publish @fireproofed/pi-b",
    ]);
    expect(manifest(root, "a").npm).toBe(true);
    expect(notes(root, "b")).toEqual([
      expect.stringContaining("pi: on npm: `pi install npm:@fireproofed/pi-b`."),
    ]);
  });

  it("goes on after a refusal, and a second run finishes what is left", async () => {
    const names = ["a", "b", "c"];
    const { root, ledger, first } = await start(names);
    const refusing = fakeNpm((args) => args[0] === "publish" && args[1]!.endsWith("pi-b"));
    expect(await publishFirst(root, folder(), first, refusing.npm)).toEqual(["b"]);
    expect(manifest(root, "b").npm).toBeUndefined();
    expect(manifest(root, "c").npm).toBe(true);

    const again = fakeNpm();
    const rest = await firstVersions(root, "HEAD", ledger, names, async (name) =>
      name.endsWith("-b") ? undefined : have(["0.2.0"]),
    );
    expect(await publishFirst(root, folder(), rest, again.npm)).toEqual([]);
    // Tokens too: a run that was cut off may not have come to them.
    expect(again.ran).toEqual([
      "publish @fireproofed/pi-b",
      ...names.map((name) => `access set mfa=publish @fireproofed/pi-${name}`),
    ]);
    expect(notes(root, "a")).toHaveLength(1);
  });

  it("marks a package that npm refuses because it had it, and one it has at an older version", async () => {
    const { root, ledger } = world({ late: "0.2.0", older: "0.3.0" });
    const first = await firstVersions(root, "HEAD", ledger, ["late", "older"], async (name) =>
      name.endsWith("-older") ? have(["0.2.0"]) : undefined,
    );
    const { npm, up } = fakeNpm((args) => args[0] === "publish");
    up.add("@fireproofed/pi-late");
    expect(await publishFirst(root, folder(), first, npm)).toEqual([]);
    expect([manifest(root, "late").npm, manifest(root, "older").npm]).toEqual([true, true]);
    expect(await toTrust(root, [], async () => have(["0.2.0"]))).toEqual(["older"]);
  });

  it("keeps asking while npm answers with errors", async () => {
    const { root, first } = await start(["a"]);
    const { npm } = fakeNpm();
    let asked = 0;
    const served = async () => {
      if (++asked < 4) throw new Error("npm answered 503");
      return true;
    };
    expect(await publishFirst(root, folder(), first, { ...npm, served })).toEqual([]);
    expect(manifest(root, "a").npm).toBe(true);
  });

  it("leaves a package that npm does not serve unmarked, and says how to turn tokens off", async () => {
    const { root, first } = await start(["a"]);
    const { npm, up, said } = fakeNpm((args) => args[0] === "access");
    expect(
      await publishFirst(root, folder(), first, { ...npm, served: async () => false }),
    ).toEqual(["a"]);
    expect(up.has("@fireproofed/pi-a")).toBe(true);
    expect(manifest(root, "a").npm).toBeUndefined();
    expect(said.join("\n")).toContain("  npm access set mfa=publish @fireproofed/pi-a");
  });
});

describe("mark", () => {
  it("adds one key and one line, and does neither twice", () => {
    const { root } = world({ a: "0.2.0" });
    mark(root, "a");
    const once = readFileSync(join(root, "plugins/a/package.json"), "utf8");
    expect(once).toContain('  "npm": true,\n  "pi": {');
    mark(root, "a");
    expect(readFileSync(join(root, "plugins/a/package.json"), "utf8")).toBe(once);
    expect(notes(root, "a")).toHaveLength(1);
  });
});

describe("npm-trust", () => {
  it("takes the releases CI has not published before, when none is named", async () => {
    const { root } = world({ a: "0.3.0", b: "0.3.0", c: "0.2.0", d: "0.3.0" }, ["a", "b", "c"]);
    const has: Npm["has"] = async (name) => have(["0.2.0"], name.endsWith("-b"));
    expect(await toTrust(root, [], has)).toEqual(["a"]);
    expect(await waitsForTrust(root, "d", "0.3.0", has)).toBe(false);
  });

  it("refuses a named plugin that is not on npm, or that CI publishes already", async () => {
    const { root } = world({ a: "0.3.0", b: "0.3.0" }, ["a", "b"]);
    await expect(
      toTrust(root, ["a", "b"], async (name) =>
        name.endsWith("-a") ? undefined : have(["0.2.0"], true),
      ),
    ).rejects.toThrow(/a: not on npm; `pnpm npm-first a` comes first\nb: CI has published it/);
  });

  it("goes on after one that npm refuses", async () => {
    const { npm, ran } = fakeNpm((args) => args.includes("@fireproofed/pi-a"));
    expect(await trust(["a", "b"], npm)).toEqual(["a"]);
    expect(ran).toEqual([
      expect.stringContaining("trust github @fireproofed/pi-a"),
      expect.stringContaining("trust github @fireproofed/pi-b"),
    ]);
  });

  it("names the workflow, environment and repository that ci.yml publishes from", () => {
    const { ran, npm } = fakeNpm();
    void trust(["a"], npm);
    expect(ran[0]).toBe(
      "trust github @fireproofed/pi-a --repo nickolaj-jepsen/agents --file ci.yml --env npm --allow-publish --yes",
    );
    const ci = readFileSync(
      fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)),
      "utf8",
    );
    expect(ci).toMatch(/\n {4}environment: npm\n/);
  });
});

describe("the command", () => {
  it("does nothing without a terminal, where nobody can give the second factor", () => {
    const run = spawnSync(
      "node",
      [fileURLToPath(new URL("npm-owner.ts", import.meta.url)), "first"],
      {
        encoding: "utf8",
      },
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/usage: pnpm npm-first/);
  });
});
