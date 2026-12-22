// The import boundaries of docs/authoring.md#import-boundaries, held by the real checker: each case
// writes a file at a path the production override's `files` glob matches, into a copy of the real
// `oxlint.config.ts` under a scratch folder, runs oxlint there and asserts the diagnostic. A rule
// whose glob stops matching a moved folder fails its rejecting case; so does a rule that is removed.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const oxlint = join(root, "tools/lint/node_modules/.bin/oxlint");
if (!existsSync(oxlint)) {
  throw new Error(`oxlint is not installed at ${oxlint}: run \`pnpm install\` first`);
}
try {
  execFileSync("git", ["--version"], { stdio: "ignore" });
} catch {
  throw new Error("git is not on PATH: the glob-membership cases read `git ls-files`");
}

type Diagnostic = { code: string; help: string; message: string; filename: string };

// BOUNDARIES_CONFIG points the cases at another config: how a repair shows its cases fail on the old one.
const config = process.env.BOUNDARIES_CONFIG ?? join(root, "oxlint.config.ts");

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "boundaries-"));
  copyFileSync(config, join(dir, "oxlint.config.ts"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Lint one file at `path` (relative to the config) holding `source`; the diagnostics it earns. */
function lint(path: string, source: string): Diagnostic[] {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, source);
  let out: string;
  try {
    out = execFileSync(oxlint, ["-c", "oxlint.config.ts", "-f", "json", path], {
      cwd: dir,
      encoding: "utf8",
    });
  } catch (e) {
    // A diagnostic makes oxlint exit nonzero; its report is still on stdout.
    out = (e as { stdout: string }).stdout;
  }
  // Only the boundary rules: a fixture is not written to satisfy the rest of the linter.
  return (JSON.parse(out) as { diagnostics: Diagnostic[] }).diagnostics.filter((d) =>
    /no-restricted-(imports|globals)/.test(d.code),
  );
}

const IMPORTS = "no-restricted-imports";
// Several patterns share one message (the test tooling's three, the other-source's two). The import
// path in a diagnostic tells them apart: a name only the `group` matches, a path only the `regex`.
const TEST_TOOLING = /Shipped code does not import the test tooling/;
const OTHER_SOURCE = /does not import another's source/;
const LIB = /A lib has no Node builtin/;
const MOD_NODE = /mod engine, which has no Node/;

function rejects(path: string, source: string, help: RegExp, code = IMPORTS) {
  const found = lint(path, source);
  expect(
    found.map((d) => `${d.code} ${d.message} ${d.help}`),
    `${path}: ${source}`,
  ).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`${code}.*${help.source}`))]));
}

function accepts(path: string, source: string) {
  expect(
    lint(path, source).map((d) => `${d.code} ${d.help}`),
    `${path}: ${source}`,
  ).toEqual([]);
}

describe("rule 1: shipped code takes no test tooling", () => {
  const shipped: [string, string][] = [
    ["a plugin's pi entry, by name", "plugins/a/src/pi.ts"],
    ["a plugin's mod, by name", "plugins/a/src/claude/panel.ts"],
    ["a plugin's other source", "plugins/a/src/helper.ts"],
    ["an app's source", "apps/b/src/cli.ts"],
    ["a kit component", "packages/ui/components/c/src/model.ts"],
    ["the kit core", "packages/ui/core/src/lines.ts"],
    ["the catalogue", "packages/ui/catalog/src/model.ts"],
    ["a runtime package", "packages/runtime/launch/src/index.ts"],
    ["a plugin's lib", "plugins/a/src/lib/x.ts"],
  ];
  for (const [what, path] of shipped) {
    // A lib or runtime package takes only the kit and the shared libraries, so its message is the lib's.
    const message = /\/lib\/|packages\/runtime/.test(path) ? LIB : TEST_TOOLING;
    it(`rejects @agents/testkit in ${what}`, () =>
      rejects(path, 'import { setup } from "@agents/testkit/setup.ts";\nsetup;\n', message));
  }
  it("rejects tools/drive by relative path in a lib", () =>
    rejects(
      "plugins/a/src/lib/x.ts",
      'import { drive } from "../../../../tools/drive/lib/x.ts";\ndrive;\n',
      TEST_TOOLING,
    ));
  it("rejects @agents/drive", () =>
    rejects(
      "plugins/a/src/pi.ts",
      'import { drive } from "@agents/drive/drive.ts";\ndrive;\n',
      TEST_TOOLING,
    ));
  it("rejects tools/drive by relative path", () =>
    rejects(
      "plugins/a/src/helper.ts",
      'import { drive } from "../../../tools/drive/lib/x.ts";\ndrive;\n',
      TEST_TOOLING,
    ));
  it("rejects a test helper by relative path", () => {
    rejects("plugins/a/src/helper.ts", 'import { f } from "./e2e/fixture.ts";\nf;\n', TEST_TOOLING);
    rejects("apps/b/src/cli.ts", 'import { f } from "./test/hold.ts";\nf;\n', TEST_TOOLING);
    rejects("plugins/a/src/helper.ts", 'import { f } from "./x.spec.ts";\nf;\n', TEST_TOOLING);
  });

  it("accepts a scenario importing the testkit", () =>
    accepts(
      "plugins/a/src/e2e/claude.scenarios.ts",
      'import { scenarios } from "@agents/testkit/scenario.ts";\nscenarios;\n',
    ));
  it("accepts a scenario next to the source importing e2e helpers", () =>
    accepts(
      "plugins/a/src/e2e/pi.scenarios.ts",
      'import { f } from "./fixture.ts";\nimport { s } from "@agents/testkit/session.ts";\nf; s;\n',
    ));
  it("accepts an app's lib spec importing the testkit", () =>
    accepts(
      "apps/b/src/lib/command.spec.ts",
      'import { ctx } from "@agents/testkit/setup.ts";\nctx;\n',
    ));
  it("accepts a plugin's spec importing the driver and the testkit", () =>
    accepts(
      "plugins/a/src/pi.spec.ts",
      'import { d } from "@agents/drive/drive.ts";\nimport { t } from "@agents/testkit/harness.ts";\nd; t;\n',
    ));
  it("accepts a kit component's scenario importing the testkit and the catalogue's e2e", () =>
    accepts(
      "packages/ui/components/c/e2e/pi.scenarios.ts",
      'import { s } from "@agents/testkit/scenario.ts";\nimport { c } from "../../../catalog/src/e2e/pi.ts";\ns; c;\n',
    ));
  it("accepts a plugin's source importing the shared packages", () =>
    accepts(
      "plugins/a/src/pi.ts",
      'import { w } from "@agents/kit-core/lines.ts";\nimport { l } from "@agents/launch/index.ts";\nimport { s } from "@agents/status/index.ts";\nw; l; s;\n',
    ));
});

describe("rule 1: the forms of the test tooling's name", () => {
  const sources = [
    "plugins/a/src/pi.ts",
    "plugins/a/src/claude.tsx",
    "plugins/a/src/helper.ts",
    "apps/b/src/cli.ts",
    "apps/site/src/pages/p.ts",
    "packages/ui/core/src/x.ts",
  ];
  for (const path of sources) {
    it(`rejects the bare names in ${path}`, () => {
      rejects(path, 'import { s } from "@agents/testkit";\ns;\n', TEST_TOOLING);
      rejects(path, 'import { d } from "@agents/drive";\nd;\n', TEST_TOOLING);
    });
  }
  it("rejects packages/testkit by relative path", () => {
    rejects(
      "plugins/a/src/helper.ts",
      'import { s } from "../../../packages/testkit/src/x.ts";\ns;\n',
      TEST_TOOLING,
    );
  });
  it("rejects the bare names in a lib", () =>
    rejects("plugins/a/src/lib/x.ts", 'import { s } from "@agents/testkit";\ns;\n', LIB));
  it("rejects the bare names in the loaders", () => {
    rejects(
      "apps/site/src/loaders/l.ts",
      'import { s } from "@agents/testkit";\ns;\n',
      TEST_TOOLING,
    );
    rejects("apps/site/src/loaders/l.ts", 'import { d } from "@agents/drive";\nd;\n', TEST_TOOLING);
  });
});

describe("rule 2: portable code takes no host API", () => {
  it("rejects node: in a plugin's lib", () =>
    rejects(
      "plugins/a/src/lib/x.ts",
      'import { readFileSync } from "node:fs";\nreadFileSync;\n',
      LIB,
    ));
  it("rejects node: in an app's lib", () =>
    rejects(
      "apps/b/src/lib/x.ts",
      'import { readFileSync } from "node:fs";\nreadFileSync;\n',
      LIB,
    ));
  it("rejects node: in a runtime package", () =>
    rejects(
      "packages/runtime/status/src/x.ts",
      'import { readFileSync } from "node:fs";\nreadFileSync;\n',
      LIB,
    ));
  it("rejects a Node global in a lib", () =>
    rejects(
      "plugins/a/src/lib/x.ts",
      "export const e = process.env;\n",
      /No Node or DOM APIs in a lib/,
      "no-restricted-globals",
    ));
  it("rejects a lib reaching the host halves", () => {
    rejects("plugins/a/src/lib/x.ts", 'import { p } from "../pi/panel.ts";\np;\n', LIB);
    rejects("plugins/a/src/lib/x.ts", 'import { p } from "../claude.tsx";\np;\n', LIB);
  });
  it("rejects a package outside the kit and the shared libraries in a lib", () =>
    rejects("plugins/a/src/lib/x.ts", 'import { c } from "chalk";\nc;\n', LIB));
  it("rejects node: in a mod", () =>
    rejects("plugins/a/src/claude/x.ts", 'import { join } from "node:path";\njoin;\n', MOD_NODE));
  it("rejects pi-tui drawing helpers in a pi entry", () =>
    rejects(
      "plugins/a/src/pi.ts",
      'import { truncateToWidth } from "@earendil-works/pi-tui";\ntruncateToWidth;\n',
      /Don't draw with pi-tui helpers/,
    ));
  it("rejects a component's internal.ts by name", () =>
    rejects(
      "plugins/a/src/pi/x.ts",
      'import { i } from "@agents/kit-band/internal.ts";\ni;\n',
      /internal\.ts is a component's own helpers/,
    ));

  it("accepts a lib importing its own files, the kit and the shared libraries", () =>
    accepts(
      "plugins/a/src/lib/x.ts",
      'import { a } from "./y.ts";\nimport { b } from "../lib/z.ts";\nimport { w } from "@agents/kit-core/lines.ts";\nimport { l } from "@agents/launch/index.ts";\nimport { s } from "@agents/status/index.ts";\na; b; w; l; s;\n',
    ));
  it("accepts a lib's spec importing node:", () =>
    accepts(
      "plugins/a/src/lib/x.spec.ts",
      'import { readFileSync } from "node:fs";\nreadFileSync;\n',
    ));
  it("accepts a pi entry importing a host API", () =>
    accepts(
      "plugins/a/src/pi.ts",
      'import { readFileSync } from "node:fs";\nimport { Key } from "@earendil-works/pi-tui";\nreadFileSync; Key;\n',
    ));
  it("accepts a mod importing the kit", () =>
    accepts("plugins/a/src/claude.tsx", 'import { w } from "@agents/kit-core/lines.ts";\nw;\n'));
});

describe("rule 2: a host adapter is its own half's", () => {
  const PI_ADAPTER = /node\.ts and pi\.ts are a pi half's/;
  const ENGINE_ADAPTER = /engine\.ts is a mod's/;
  const contract = 'import type { Host } from "@agents/host/contract.ts";\nexport type H = Host;\n';
  for (const name of ["node.ts", "pi.ts"]) {
    const source = `import { h } from "@agents/host/${name}";\nh;\n`;
    it(`rejects @agents/host/${name} in a lib`, () => {
      rejects("plugins/a/src/lib/x.ts", source, LIB);
      rejects("packages/runtime/status/src/x.ts", source, LIB);
    });
    it(`rejects @agents/host/${name} in a mod`, () => {
      rejects("plugins/a/src/claude.tsx", source, PI_ADAPTER);
      rejects("plugins/a/src/claude/x.ts", source, PI_ADAPTER);
      rejects("plugins/a/src/claude.test.tsx", source, PI_ADAPTER);
    });
    it(`accepts @agents/host/${name} in a pi half`, () => {
      accepts("plugins/a/src/pi.ts", source);
      accepts("plugins/a/src/pi/x.ts", source);
      accepts("plugins/a/src/pi/x.spec.ts", source);
    });
  }
  const engine = 'import { engineHost } from "@agents/host/engine.ts";\nengineHost;\n';
  it("rejects @agents/host/engine.ts in a lib", () => {
    rejects("plugins/a/src/lib/x.ts", engine, LIB);
    rejects("packages/runtime/status/src/x.ts", engine, LIB);
  });
  it("rejects @agents/host/engine.ts in a pi half", () => {
    rejects("plugins/a/src/pi.ts", engine, ENGINE_ADAPTER);
    rejects("plugins/a/src/pi/x.ts", engine, ENGINE_ADAPTER);
    rejects("plugins/a/src/pi/x.spec.ts", engine, ENGINE_ADAPTER);
  });
  it("accepts @agents/host/engine.ts in a mod", () => {
    accepts("plugins/a/src/claude.tsx", engine);
    accepts("plugins/a/src/claude/x.ts", engine);
    accepts("plugins/a/src/claude.test.tsx", engine);
  });
  it("accepts the contract everywhere", () => {
    for (const path of [
      "plugins/a/src/lib/x.ts",
      "plugins/a/src/pi.ts",
      "plugins/a/src/pi/x.ts",
      "plugins/a/src/claude.tsx",
      "plugins/a/src/claude/x.ts",
      "packages/runtime/status/src/x.ts",
    ]) {
      accepts(path, contract);
    }
  });
  it("lets the node adapter take Node, and keeps the engine's adapter portable", () => {
    accepts(
      "packages/runtime/host/src/node.ts",
      'import { execFile } from "node:child_process";\nimport type { Host } from "./contract.ts";\nexport const e: Host | typeof execFile = process.env.X ? execFile : execFile;\n',
    );
    rejects(
      "packages/runtime/host/src/engine.ts",
      'import { readFileSync } from "node:fs";\nreadFileSync;\n',
      LIB,
    );
    rejects(
      "packages/runtime/host/src/node.ts",
      'import { s } from "@agents/testkit/setup.ts";\ns;\n',
      TEST_TOOLING,
    );
  });
});

describe("rule 2: the host package's own files keep to their half", () => {
  const SIBLING = /is its own half's/;
  const contract = "packages/runtime/host/src/contract.ts";
  const engine = "packages/runtime/host/src/engine.ts";
  for (const name of ["node.ts", "pi.ts", "engine.ts"]) {
    it(`rejects ./${name} imported by the contract`, () => {
      rejects(contract, `import { h } from "./${name}";\nh;\n`, SIBLING);
      rejects(contract, `export * from "./${name}";\n`, SIBLING);
    });
  }
  for (const name of ["node.ts", "pi.ts"]) {
    it(`rejects ./${name} imported by the engine adapter`, () => {
      rejects(engine, `import { h } from "./${name}";\nh;\n`, SIBLING);
      rejects(engine, `export * from "./${name}";\n`, SIBLING);
    });
  }
  it("accepts the contract in the engine adapter", () =>
    accepts(engine, 'import type { Host } from "./contract.ts";\nexport type H = Host;\n'));
  for (const file of ["node.ts", "pi.ts"]) {
    const path = `packages/runtime/host/src/${file}`;
    it(`holds ${file} to what a pi half is held to, and out of the engine adapter`, () => {
      rejects(path, 'import { h } from "./engine.ts";\nh;\n', /engine\.ts is a mod's/);
      rejects(path, 'import { h } from "@agents/host/engine.ts";\nh;\n', /engine\.ts is a mod's/);
      rejects(path, 'import { Text } from "@earendil-works/pi-tui";\nText;\n', /pi-tui helpers/);
      rejects(path, 'import { Type } from "@earendil-works/pi-ai";\nType;\n', /from typebox/);
      rejects(path, 'import { x } from "@agents/kit-core/internal.ts";\nx;\n', /internal\.ts is/);
    });
  }
  it("rejects the node adapter by a relative path from a lib and a mod", () => {
    const into = "../../../../packages/runtime/host/src/node.ts";
    const source = `import { nodeHost } from "${into}";\nnodeHost;\n`;
    rejects("plugins/a/src/lib/x.ts", source, OTHER_SOURCE);
    rejects("plugins/a/src/claude/x.ts", source, OTHER_SOURCE);
    rejects("plugins/a/src/pi/x.ts", source, OTHER_SOURCE);
    rejects(
      "plugins/a/src/claude.tsx",
      `import { nodeHost } from "../../../packages/runtime/host/src/node.ts";\nnodeHost;\n`,
      OTHER_SOURCE,
    );
  });
});

describe("rule 3: one plugin does not reach into another", () => {
  const sources: [string, string][] = [
    ["a plugin's lib", "plugins/a/src/lib/x.ts"],
    ["a plugin's pi entry", "plugins/a/src/pi.ts"],
    ["a plugin's mod", "plugins/a/src/claude/x.ts"],
    ["an app", "apps/b/src/cli.ts"],
  ];
  for (const [what, path] of sources) {
    // The relative regex has two alternatives: a sibling folder's `src` and a `plugins/` or `apps/` folder.
    it(`rejects a sibling folder's src by relative path from ${what}`, () => {
      const up = "../".repeat(path.split("/").length - 2);
      rejects(path, `import { x } from "${up}other/src/lib/x.ts";\nx;\n`, OTHER_SOURCE);
    });
    it(`rejects a plugins/ folder by relative path from ${what}`, () => {
      const up = "../".repeat(path.split("/").length - 1);
      rejects(path, `import { x } from "${up}plugins/other/src/pi.ts";\nx;\n`, OTHER_SOURCE);
      rejects(path, `import { x } from "${up}apps/other/x.ts";\nx;\n`, OTHER_SOURCE);
    });
  }
  // A package name is closed deep as well as bare, wherever the file sits.
  const deep = [
    "@nickolaj-jepsen/docfix",
    "@nickolaj-jepsen/docfix/src/lib/x.ts",
    "@agents/updates",
    "@agents/updates/src/x.ts",
    "@agents/site",
    "@agents/site/src/x.ts",
  ];
  const everywhere: [string, string][] = [
    ...sources,
    ["a plugin's claude.tsx", "plugins/a/src/claude.tsx"],
    ["a plugin's pi folder", "plugins/a/src/pi/x.ts"],
    ["a plugin's other source", "plugins/a/src/x.ts"],
    ["a kit core file", "packages/ui/core/src/x.ts"],
    ["a kit component", "packages/ui/components/c/src/x.ts"],
    ["the catalogue", "packages/ui/catalog/src/x.ts"],
    ["a runtime package", "packages/runtime/status/src/x.ts"],
    ["a plugin's spec", "plugins/a/src/x.spec.ts"],
    ["a pi spec", "plugins/a/src/pi/x.spec.ts"],
    ["a mod's spec", "plugins/a/src/claude/x.spec.ts"],
    ["a scenario", "plugins/a/src/e2e/x.scenarios.ts"],
    ["a kit scenario", "packages/ui/components/c/e2e/x.scenarios.ts"],
    ["a kit spec", "packages/ui/core/src/x.spec.ts"],
    ["a site page", "apps/site/src/pages/p.ts"],
    ["a site loader", "apps/site/src/loaders/l.ts"],
    ["the site's content config", "apps/site/src/content.config.ts"],
  ];
  for (const [what, path] of everywhere) {
    it(`rejects a package name, deep or bare, from ${what}`, () => {
      for (const name of deep) {
        rejects(path, `import { x } from "${name}";\nx;\n`, OTHER_SOURCE);
      }
    });
  }
  it("rejects a plugin importing an app's source", () =>
    rejects(
      "plugins/a/src/pi.ts",
      'import { x } from "../../../apps/b/src/git.ts";\nx;\n',
      OTHER_SOURCE,
    ));
  it("rejects a kit file importing a plugin", () =>
    rejects(
      "packages/ui/core/src/x.ts",
      'import { x } from "../../../../plugins/a/src/pi.ts";\nx;\n',
      OTHER_SOURCE,
    ));
  it("rejects another plugin from a spec", () =>
    rejects(
      "plugins/a/src/lib/x.spec.ts",
      'import { x } from "../../../other/src/lib/x.ts";\nx;\n',
      OTHER_SOURCE,
    ));

  it("accepts a plugin's own files and the shared packages", () =>
    accepts(
      "plugins/a/src/pi.ts",
      'import { x } from "./lib/x.ts";\nimport { y } from "../src/lib/y.ts";\nimport { w } from "@agents/kit-core/lines.ts";\nimport { a } from "@agents/actions/index.ts";\nx; y; w; a;\n',
    ));
  it("accepts an app importing its own files", () =>
    accepts("apps/b/src/cli.ts", 'import { x } from "./core/json.ts";\nx;\n'));
});

describe("test files keep the host half's bans and take the testkit", () => {
  const PI_TUI = /Don't draw with pi-tui helpers/;
  it("rejects pi-tui drawing helpers and Type from pi-ai in a pi spec", () => {
    rejects(
      "plugins/a/src/pi.spec.ts",
      'import { truncateToWidth } from "@earendil-works/pi-tui";\ntruncateToWidth;\n',
      PI_TUI,
    );
    rejects(
      "plugins/a/src/pi/x.spec.ts",
      'import { truncateToWidth } from "@earendil-works/pi-tui";\ntruncateToWidth;\n',
      PI_TUI,
    );
    rejects(
      "plugins/a/src/pi/sub/x.test.tsx",
      'import { Type } from "@earendil-works/pi-ai";\nType;\n',
      /Import Type from typebox/,
    );
  });
  it("rejects pi-tui and node: in a mod's spec", () => {
    rejects(
      "plugins/a/src/claude/x.spec.ts",
      'import { Key } from "@earendil-works/pi-tui";\nKey;\n',
      /A mod runs in Claude Code, which has no pi-tui/,
    );
    rejects(
      "plugins/a/src/claude/x.spec.ts",
      'import { join } from "node:path";\njoin;\n',
      MOD_NODE,
    );
    rejects(
      "plugins/a/src/claude.test.tsx",
      'import { join } from "node:path";\njoin;\n',
      MOD_NODE,
    );
  });
  it("rejects a component's internal.ts in a spec", () =>
    rejects(
      "plugins/a/src/x.spec.ts",
      'import { i } from "@agents/kit-band/internal.ts";\ni;\n',
      /internal\.ts is a component's own helpers/,
    ));
  it("accepts the testkit and the driver in a pi spec and a mod's spec", () => {
    const source =
      'import { t } from "@agents/testkit/harness.ts";\nimport { d } from "@agents/drive/drive.ts";\nt; d;\n';
    accepts("plugins/a/src/pi/x.spec.ts", source);
    accepts("plugins/a/src/claude/x.spec.tsx", source);
    accepts("plugins/a/src/claude.test.tsx", source);
  });
  it("accepts the testkit in the tsx and test-folder variants", () => {
    const source = 'import { t } from "@agents/testkit/harness.ts";\nt;\n';
    accepts("plugins/a/src/x.spec.tsx", source);
    accepts("plugins/a/src/e2e/x.scenarios.tsx", source);
    accepts("plugins/a/src/test/helper.ts", source);
    accepts("apps/b/src/test/helper.ts", source);
    accepts("packages/ui/core/src/x.spec.tsx", source);
  });
});

describe("the site's pages", () => {
  const MSG = /Pages import only types from tools\/ and packages\/ui\//;
  it("rejects a page importing the model's code", () => {
    rejects(
      "apps/site/src/pages/p.ts",
      'import { load } from "../../../../tools/build/content.ts";\nload;\n',
      MSG,
    );
    rejects(
      "apps/site/src/components/c.ts",
      'import { m } from "../../../../packages/ui/catalog/src/model.ts";\nm;\n',
      MSG,
    );
  });
  it("accepts a page importing types from there", () =>
    accepts(
      "apps/site/src/pages/p.ts",
      'import type { Content } from "../../../../tools/build/content.ts";\nexport type T = Content;\n',
    ));
  it("accepts a loader importing the model's code", () => {
    accepts(
      "apps/site/src/loaders/l.ts",
      'import { load } from "../../../../tools/build/content.ts";\nload;\n',
    );
    accepts(
      "apps/site/src/content.config.ts",
      'import { m } from "../../../packages/ui/catalog/src/model.ts";\nm;\n',
    );
  });
  it("rejects a loader reaching a plugin, another app or the test tooling", () => {
    rejects(
      "apps/site/src/loaders/l.ts",
      'import { x } from "@agents/testkit/x.ts";\nx;\n',
      TEST_TOOLING,
    );
    rejects(
      "apps/site/src/loaders/l.ts",
      'import { x } from "../../../../plugins/o/src/x.ts";\nx;\n',
      OTHER_SOURCE,
    );
    rejects(
      "apps/site/src/loaders/l.ts",
      'import { x } from "@nickolaj-jepsen/other";\nx;\n',
      OTHER_SOURCE,
    );
    rejects(
      "apps/site/src/content.config.ts",
      'import { x } from "../../../tools/drive/lib/x.ts";\nx;\n',
      TEST_TOOLING,
    );
  });
});

/** `a.{b,c{d,e}}` as `a.b`, `a.cd`, `a.ce`. */
function expandBraces(glob: string): string[] {
  const open = glob.indexOf("{");
  if (open < 0) return [glob];
  let depth = 0;
  const cuts: number[] = [open];
  let close = -1;
  for (let i = open; i < glob.length; i++) {
    if (glob[i] === "{") depth++;
    else if (glob[i] === "}" && --depth === 0) {
      close = i;
      break;
    } else if (glob[i] === "," && depth === 1) cuts.push(i);
  }
  cuts.push(close);
  const head = glob.slice(0, open);
  const tail = glob.slice(close + 1);
  return cuts
    .slice(0, -1)
    .flatMap((from, k) => expandBraces(head + glob.slice(from + 1, cuts[k + 1]) + tail));
}

describe("every override's glob matches a tracked file", async () => {
  const loaded = (await import(pathToFileURL(join(root, "oxlint.config.ts")).href)) as {
    default: { overrides: { files: string[] }[] };
  };
  const globs = [...new Set(loaded.default.overrides.flatMap((o) => o.files))];
  // Git's glob has no braces, so a glob is tried as each of its expansions; one must match.
  for (const glob of globs) {
    it(glob, () => {
      const out = expandBraces(glob).map((g) =>
        execFileSync("git", ["ls-files", "--", `:(glob)${g}`], { cwd: root, encoding: "utf8" }),
      );
      expect(out.join("").trim(), `${glob} matches nothing: the rule it sits in is dead`).not.toBe(
        "",
      );
    });
  }
});

describe("the testkit imports no driver", () => {
  const DRIVER = /imports no driver or runner/;
  const path = "packages/testkit/src/x.ts";
  it("rejects the driver by name", () => {
    rejects(path, 'import { d } from "@agents/drive/drive.ts";\nd;\n', DRIVER);
    rejects(path, 'import { d } from "@agents/drive";\nd;\n', DRIVER);
  });
  it("rejects the driver by relative path", () =>
    rejects(path, 'import { d } from "../../../tools/drive/lib/setup.ts";\nd;\n', DRIVER));
  it("still rejects another plugin's source", () =>
    rejects(path, 'import { d } from "../../../plugins/o/src/x.ts";\nd;\n', OTHER_SOURCE));
  it("accepts node: builtins and its own modules", () =>
    accepts(
      path,
      'import { join } from "node:path";\nimport { s } from "./setup.ts";\njoin; s;\n',
    ));
});
