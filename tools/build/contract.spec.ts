import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkContract, contractOf, ContractError } from "./contract.ts";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A plugin folder holding `files`, by path. */
function plugin(files: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "contract-spec-")));
  made.push(dir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const STATE = [
  'import type { Item } from "../lib/items.ts";',
  "",
  "/** The screen's own state. */",
  "export type View = { focus: string | null };",
  "",
  'declare module "claude-code" {',
  "  interface PluginState {",
  "    items: {",
  "      list: Shaped<Item[]>;",
  "      view: Shaped<View>;",
  "    };",
  "  }",
  "}",
  "",
].join("\n");

const LIB = [
  'export type Kind = "a" | "b";',
  'export const KINDS: readonly Kind[] = ["a", "b"];',
  "type Tag = { name: string };",
  "/** One thing in the list. */",
  "export type Item = { id: string; kind: Kind; tags: Tag[] };",
  "export type Unused = { never: true };",
  "export const count = (items: readonly Item[]) => items.length;",
  "",
].join("\n");

/** Each top-level statement's first line: what validate reads. */
const topLevel = (text: string) =>
  text.split("\n").filter((line) => /^\S/.test(line) && !/^(\/\/|\/\*\*?|\*|})/.test(line));

describe("checkContract", () => {
  it("names each line validate would refuse", () => {
    const problems = checkContract(
      [
        'import type { Item } from "../lib/items.ts";',
        "declare const KINDS: readonly string[];",
        "type Kind = (typeof KINDS)[number];",
        "export type Fine = { kind: Kind };",
        'export type { Item } from "../lib/items.ts";',
        '/// <reference types="node" />',
        "export function go(): void;",
        'declare module "elsewhere" {}',
        "",
      ].join("\n"),
    );
    expect(problems).toEqual([
      expect.stringMatching(/^line 1: .*import.*: import type \{ Item \}/),
      expect.stringMatching(/^line 2: .*value.*: declare const KINDS/),
      expect.stringMatching(/^line 3: .*export.*: type Kind/),
      expect.stringMatching(/^line 5: .*from.*: export type \{ Item \}/),
      expect.stringMatching(/^line 6: .*reference/),
      expect.stringMatching(/^line 7: .*value.*: export function go/),
      expect.stringMatching(/^line 8: .*claude-code.*: declare module "elsewhere"/),
    ]);
  });

  it("names an import type expression wherever it stands, on its own line", () => {
    const problems = checkContract(
      [
        'export type A = import("node:fs").Stats;',
        'export type B = typeof import ("node:path");',
        "export type C =",
        "  | string",
        "  | import(",
        '      "node:os"',
        "    ).Foo;",
        "export type D = {",
        '  a: import("x").B;',
        "};",
        'declare module "claude-code" {',
        "  interface PluginState {",
        '    x: import("y").Z;',
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    expect(problems).toEqual([
      expect.stringMatching(/^line 1: .*`import` reaches outside.*: export type A/),
      expect.stringMatching(/^line 2: .*`import` reaches outside.*: export type B/),
      expect.stringMatching(/^line 5: .*`import` reaches outside/),
      expect.stringMatching(/^line 9: .*`import` reaches outside.*a: import/),
      expect.stringMatching(/^line 13: .*`import` reaches outside.*x: import/),
    ]);
  });

  it("passes the word import as a property, a method, a string, a template or a comment", () => {
    expect(
      checkContract(
        [
          "export interface Ok {",
          "  import: string;",
          "  import?: number;",
          "  import(): void;",
          '  s: "import(\\"x\\")";',
          "  t: `import(${string})`;",
          '  // import("x")',
          '  /* import("x") */',
          "}",
          "export type R = { import: string };",
          "",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("holds the statements inside the claude-code module to what validate refuses there", () => {
    const refused = [
      "const x: 1;",
      "function f(): void;",
      "class C {}",
      "let y: 2;",
      "var v: 1;",
      "enum E { A }",
      "declare const q: 1;",
      "export const z: 1;",
      'import type { Z } from "x";',
      'export * from "x";',
      'declare module "other" {}',
      "declare global {}",
      'require("x");',
      '/// <reference path="x" />',
    ];
    const problems = checkContract(
      ['declare module "claude-code" {', ...refused.map((s) => `  ${s}`), "}", ""].join("\n"),
    );
    expect(problems.map((p) => p.split(":")[0])).toEqual(refused.map((_, i) => `line ${i + 2}`));
  });

  it("passes inside the claude-code module what validate accepts there", () => {
    expect(
      checkContract(
        [
          'declare module "claude-code" {',
          "  type T = 1;",
          "  export type U = 1;",
          "  interface PluginState { extra: number }",
          "  namespace N {}",
          "  export {};",
          "}",
          "export type After = 1;",
          "",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("goes on to the top level after the module block", () => {
    expect(
      checkContract(
        ['declare module "claude-code" {', "  type T = 1;", "}", "const x: 1;", ""].join("\n"),
      ),
    ).toEqual([expect.stringMatching(/^line 4: .*value/)]);
  });

  it("names a type the generated block and the state file both declare", () => {
    expect(checkContract("export type View = { a: 1 };\n\nexport type View = { b: 2 };\n")).toEqual(
      [expect.stringMatching(/^line 3: View is declared twice/)],
    );
  });

  it("passes a contract of exported types and the claude-code module", () => {
    expect(
      checkContract(
        [
          "// A comment, and a type spread over lines.",
          "export type Said = {",
          '  text: string; // "declare const" in a comment is no statement',
          "  status: 'a' | 'b';",
          "};",
          "export interface Seen { at: string }",
          STATE.split("\n").slice(1).join("\n"),
        ].join("\n"),
      ),
    ).toEqual([]);
  });
});

describe("contractOf", () => {
  it("copies a state file that imports nothing, byte for byte", async () => {
    const own = STATE.split("\n").slice(1).join("\n").replace("Item", "string");
    const dir = plugin({ "src/claude/types.d.ts": own });
    expect(await contractOf(dir, "src/claude/types.d.ts")).toBe(own);
  });

  it("writes the lib's types the state imports, exported, and the state block as it is", async () => {
    const dir = plugin({ "src/lib/items.ts": LIB, "src/claude/types.d.ts": STATE });
    const text = await contractOf(dir, "src/claude/types.d.ts");
    expect(checkContract(text)).toEqual([]);
    const statements = topLevel(text);
    // Only what the state reaches, every top-level type exported, and nothing else.
    expect(
      statements.filter((s) => s.startsWith("export type ")).map((s) => s.split(/[ =<]/)[2]),
    ).toEqual(["Kind", "Tag", "Item", "View"]);
    expect(statements.filter((s) => !s.startsWith("export type "))).toEqual([
      'declare module "claude-code" {',
    ]);
    expect(text).not.toMatch(/^import|KINDS|Unused|count/m);
    expect(text).toContain("/** One thing in the list. */");
    // The hand block, augmentation and all, is kept as written, less its import.
    expect(text).toContain(STATE.split("\n").slice(2).join("\n"));
  });

  it("fails the build, naming the line, on a lib type that is not a plain alias", async () => {
    const dir = plugin({
      "src/lib/items.ts": [
        'export const KINDS = ["a", "b"] as const;',
        "export type Item = { kind: (typeof KINDS)[number] };",
        "",
      ].join("\n"),
      "src/claude/types.d.ts": STATE,
    });
    const error = await contractOf(dir, "src/claude/types.d.ts").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContractError);
    expect((error as Error).message).toMatch(
      /src\/claude\/types\.d\.ts.*\n.*line \d+: .*value.*: declare const KINDS/,
    );
  });

  it("fails the build, naming the line, on a lib type that reaches a package's", async () => {
    const dir = plugin({
      "src/lib/items.ts": [
        'import type { Host } from "@agents/host/contract.ts";',
        "export type Item = { id: string; host: Host };",
        "",
      ].join("\n"),
      "src/claude/types.d.ts": STATE,
    });
    await expect(contractOf(dir, "src/claude/types.d.ts")).rejects.toThrow(
      /line \d+: `import` reaches outside the file.*: import .*@agents\/host\/contract\.ts/,
    );
  });

  it("refuses an import of a package, which the build cannot inline", async () => {
    const dir = plugin({
      "src/claude/types.d.ts": 'import type { Host } from "@agents/host/contract.ts";\n' + STATE,
    });
    await expect(contractOf(dir, "src/claude/types.d.ts")).rejects.toThrow(
      /line 1: .*the plugin's own files/,
    );
  });

  it("names the type and the file when a state file imports what the lib does not export", async () => {
    const dir = plugin({
      "src/lib/items.ts": LIB,
      "src/claude/types.d.ts": STATE.replace("{ Item }", "{ Item, Nope }"),
    });
    await expect(contractOf(dir, "src/claude/types.d.ts")).rejects.toThrow(/Nope.*items/s);
  });

  it("reads an import list spread over lines", async () => {
    const dir = plugin({
      "src/lib/items.ts": LIB,
      "src/claude/types.d.ts": STATE.replace(
        '{ Item } from "../lib/items.ts"',
        '{\n  Item,\n  Kind,\n} from "../lib/items.ts"',
      ),
    });
    const text = await contractOf(dir, "src/claude/types.d.ts");
    expect(checkContract(text)).toEqual([]);
    expect(text).not.toMatch(/^import|^  Kind,/m);
    expect(text).toContain("export type Kind =");
  });

  it("keeps two lib types of one name apart, as the bundler renames the second", async () => {
    const dir = plugin({
      "src/lib/items.ts": LIB,
      "src/lib/more.ts": [
        "type Tag = { label: number };",
        "export type More = { tag: Tag };",
        "",
      ].join("\n"),
      "src/claude/types.d.ts": 'import type { More } from "../lib/more.ts";\n' + STATE,
    });
    const text = await contractOf(dir, "src/claude/types.d.ts");
    expect(checkContract(text)).toEqual([]);
    expect(text).toMatch(/^export type Tag\$1 = \{\n {2}label: number;/m);
    expect(text).toMatch(/^export type Tag = \{\n {2}name: string;/m);
  });

  it("says how to write an import of the plugin's own files that the build cannot read", async () => {
    const dir = plugin({
      "src/lib/items.ts": LIB,
      "src/claude/types.d.ts": STATE.replace("{ Item }", "Item"),
    });
    await expect(contractOf(dir, "src/claude/types.d.ts")).rejects.toThrow(
      /line 1: .*import type \{ A \} from "\.\.\/lib/,
    );
  });
});
