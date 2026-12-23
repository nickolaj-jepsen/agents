/**
 * The mod's state contract, `dist/types.d.ts`: the file `claude.types` names in `package.json`
 * (`src/claude/types.d.ts`), as Claude Code takes it.
 *
 * Claude Code reads the contract as a file of its own (`claude plugin validate --strict` says what
 * it refuses): types only, every top-level one exported, nothing that reaches outside the file and
 * no `declare` but `declare module "claude-code" { ... }`. A state file that imports nothing is
 * copied as it is. One that imports types from the plugin's own files (`import type { Suggestion }
 * from "../../../../packages/runtime/docfix/src/docfix.ts"`, which `tsc` reads in source) opts in to a generated block: the build
 * bundles the declarations of the types it imports, and of what they reach, into one block,
 * exports each, and writes that block followed by the state file less its imports.
 *
 * The lib types that reach a contract are plain aliases: `type Kind = "a" | "b"` with the
 * constant typed from it, not `(typeof KINDS)[number]`, which would carry the constant along. The
 * build adds `export` and nothing else, and fails, naming each line, when the result holds what
 * validate refuses.
 */
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { build } from "tsdown";

/** A contract validate would refuse: `problems` are `line <n>: <why>: <the line>`. */
export class ContractError extends Error {
  // Fields, not parameter properties: node runs the build tool with its types stripped.
  readonly file: string;
  readonly problems: readonly string[];
  constructor(file: string, problems: readonly string[]) {
    super(
      `${file}: the contract holds what \`claude plugin validate --strict\` refuses:\n` +
        problems.map((p) => `  ${p}`).join("\n"),
    );
    this.name = "ContractError";
    this.file = file;
    this.problems = problems;
  }
}

const WHY = {
  import: "`import` reaches outside the file; the contract must be self-contained",
  from: "`export … from` reaches outside the file; the contract must be self-contained",
  reference: "a `/// <reference>` reaches outside the file; the contract must be self-contained",
  value: "a value declares something that runs; a contract holds types only",
  declare: "a top-level `declare` opens only `declare module 'claude-code' { … }`",
  unexported:
    "a top-level type without `export` would be global in a dependent's program; export it",
  nested:
    "a nested `module` or `global` augments another module or the global scope; the contract may only augment 'claude-code', at its top level",
  list: "an export list; export each type where it is declared",
  other: "not a type; a contract holds exported types and `declare module 'claude-code'` only",
};

/** Why validate would refuse a top-level statement that starts with `head`, or undefined. */
function refusal(head: string): string | undefined {
  if (/^import\b/.test(head) || /^require\b/.test(head)) return WHY.import;
  if (/^export\s+(type\s+)?(\*|\{)/.test(head)) return /\bfrom\b/.test(head) ? WHY.from : WHY.list;
  if (/^(export\s+)?(declare\s+)?(const|let|var|function|class|abstract|enum|async)\b/.test(head))
    return WHY.value;
  if (/^declare\s+module\s+(["'])claude-code\1/.test(head)) return undefined;
  if (/^(export\s+)?declare\b/.test(head)) return WHY.declare;
  if (/^export\s+(type|interface)\s+[\w$]/.test(head)) return undefined;
  if (/^(type|interface)\s+[\w$]/.test(head)) return WHY.unexported;
  return WHY.other;
}

/**
 * Why validate would refuse a statement directly inside `declare module "claude-code" { … }`, or
 * undefined. It is laxer there than at the top level (found by trying each on `claude plugin
 * validate --strict`): an unexported type or interface, a namespace, `export {}` and `export
 * default` pass; what runs, what reaches outside and a nested module or `global` do not.
 */
function moduleRefusal(head: string): string | undefined {
  if (/^import\b/.test(head) || /^require\b/.test(head)) return WHY.import;
  if (/^export\s+(type\s+)?(\*|\{)/.test(head) && /\bfrom\b/.test(head)) return WHY.from;
  if (/^(export\s+)?(declare\s+)?(const|let|var|function|class|abstract|enum|async)\b/.test(head))
    return WHY.value;
  if (/^(export\s+)?(declare\s+)?(module\s+["']|global\b)/.test(head)) return WHY.nested;
  return undefined;
}

/**
 * The first line of each top-level statement, with its 1-based number. Comments and strings are
 * skipped, and so is anything inside brackets but the statements directly inside `declare module
 * "claude-code" { … }`, which come back with `inModule`. A statement starts at depth 0 (1 in the
 * module) after a `;` or the
 * `}` that closes a body, or with a word at the start of a line; a line that goes on with an operator (`|`,
 * `>`) or under one that has not ended (`type A =`) is the statement before it.
 */
function statements(text: string): { line: number; head: string; inModule: boolean }[] {
  const lines = text.split("\n");
  const found: { line: number; head: string; inModule: boolean }[] = [];
  let depth = 0;
  let ended = true;
  let comment = false;
  let quote = "";
  // A `}` back at depth 0 ends a statement whose body it closes (an interface, a module), not a
  // type or an import list that goes on (`} from`, `} | {`).
  let block = false;
  // The `{` that opens the claude-code module is next, then its body is read like the top level.
  let opensModule = false;
  let inModule = false;
  lines.forEach((line, i) => {
    const base = inModule ? 1 : 0;
    if (depth === base && !comment && !quote && /^\s*\/\/\/\s*<reference\b/.test(line))
      found.push({ line: i + 1, head: line.trim(), inModule });
    for (let c = 0; c < line.length; c++) {
      const ch = line[c]!;
      if (comment) {
        if (ch === "*" && line[c + 1] === "/") {
          comment = false;
          c++;
        }
        continue;
      }
      if (quote) {
        if (ch === "\\") c++;
        else if (ch === quote) quote = "";
        continue;
      }
      if (ch === "/" && line[c + 1] === "/") break;
      if (ch === "/" && line[c + 1] === "*") {
        comment = true;
        c++;
        continue;
      }
      if (/\s/.test(ch)) continue;
      if (depth === (inModule ? 1 : 0) && /[\w$@]/.test(ch) && (ended || c === 0)) {
        const head = line.slice(c).trim();
        found.push({ line: i + 1, head, inModule });
        if (!inModule) opensModule = /^declare\s+module\s+(["'])claude-code\1/.test(head);
        block =
          /^(export\s+)?(declare\s+)?(interface|module|namespace|global|function|class|enum)\b/.test(
            head,
          );
      }
      ended = false;
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if ("{[(".includes(ch)) {
        depth++;
        if (depth === 1 && ch === "{" && opensModule) {
          inModule = true;
          opensModule = false;
          ended = true;
        }
      } else if ("}])".includes(ch)) {
        depth = Math.max(0, depth - 1);
        // The module's own `}` ends it; inside it, one ends an interface or namespace body.
        const closesModule = inModule && depth === 0;
        if (closesModule) inModule = false;
        ended = ch === "}" && (closesModule || (depth === (inModule ? 1 : 0) && block));
      } else if (ch === ";" && depth === (inModule ? 1 : 0)) ended = true;
    }
    // A string ends on its line; only a template literal goes on.
    if (quote !== "`") quote = "";
  });
  return found;
}

/**
 * `text` with every comment and the inside of every string and template blanked (quotes and line
 * breaks kept, so offsets and lines hold), for a search that must not see a word in either.
 */
function blank(text: string): string {
  let out = "";
  let quote = "";
  for (let c = 0; c < text.length; c++) {
    const ch = text[c]!;
    if (quote) {
      if (ch === "\\") {
        out += " " + (text[c + 1] === "\n" ? "\n" : " ");
        c++;
      } else if (ch === quote) {
        quote = "";
        out += ch;
      } else if (ch === "\n" && quote !== "`") {
        quote = "";
        out += ch;
      } else out += ch === "\n" ? ch : " ";
    } else if (ch === "/" && text[c + 1] === "/") {
      while (c < text.length && text[c] !== "\n") out += text[c++] === "\n" ? "" : " ";
      c--;
    } else if (ch === "/" && text[c + 1] === "*") {
      const end = text.indexOf("*/", c + 2);
      const to = end < 0 ? text.length : end + 2;
      out += text.slice(c, to).replace(/[^\n]/g, " ");
      c = to - 1;
    } else {
      if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      out += ch;
    }
  }
  return out;
}

/**
 * `import("x")` in a type, which validate refuses wherever it stands. The argument is a string, so
 * a method named `import` (`import(): void`, which validate takes) is told apart by its argument.
 */
const IMPORT_EXPRESSION = /(?<![\w$.])import\s*\(\s*["'`]/g;

/** What validate would refuse in a contract, a line each: `line <n>: <why>: <the line>`. */
export function checkContract(text: string): string[] {
  const aliases = new Set<string>();
  const stripped = blank(text);
  const found = statements(text).flatMap(({ line, head, inModule }) => {
    const why = head.startsWith("///")
      ? WHY.reference
      : inModule
        ? moduleRefusal(head)
        : refusal(head);
    if (why === WHY.import && /^import\b[^"']*["']\./.test(head))
      return [
        `line ${line}: ${why}; for the plugin's own files write \`import type { A } from "../lib/…"\`: ${head}`,
      ];
    if (why) return [`line ${line}: ${why}: ${head}`];
    // Interfaces merge; a type alias declared twice (the lib's and the state's) is an error.
    const alias = /^export\s+type\s+([\w$]+)/.exec(head)?.[1];
    if (!alias) return [];
    if (aliases.has(alias))
      return [`line ${line}: ${alias} is declared twice; rename one: ${head}`];
    aliases.add(alias);
    return [];
  });
  // An import type expression, `import("x").A`, anywhere: in a type, a property, a block.
  const seen = new Set(found.filter((p) => p.includes(WHY.import)).map((p) => p.split(":")[0]));
  const lines = text.split("\n");
  const expressions = [...stripped.matchAll(IMPORT_EXPRESSION)].flatMap((m) => {
    const line = stripped.slice(0, m.index).split("\n").length;
    if (seen.has(`line ${line}`)) return [];
    seen.add(`line ${line}`);
    return [`line ${line}: ${WHY.import}: ${lines[line - 1]!.trim()}`];
  });
  const at = (p: string) => Number(/^line (\d+)/.exec(p)?.[1] ?? 0);
  return [...found, ...expressions].sort((a, b) => at(a) - at(b));
}

type Import = { names: string[]; from: string };

/** The state file's `import type { … } from "./…"` statements, and the file without them. */
function stateImports(source: string): { imports: Import[]; rest: string; problems: string[] } {
  const imports: Import[] = [];
  const problems: string[] = [];
  const pattern = /^import\s+type\s*\{([^}]*)\}\s*from\s*(["'])([^"']+)\2;?[ \t]*(\n|$)/gm;
  const rest = source.replace(pattern, (whole, list: string, _q, from: string, _nl, at: number) => {
    const line = source.slice(0, at).split("\n").length;
    const head = whole.split("\n")[0]!;
    const names = list
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
    if (!from.startsWith("."))
      problems.push(
        `line ${line}: import only from the plugin's own files, which the build inlines: ${head}`,
      );
    else if (names.some((n) => /\s/.test(n)))
      problems.push(`line ${line}: import each type by its own name, with no \`as\`: ${head}`);
    else imports.push({ names, from });
    return "";
  });
  return { imports, rest, problems };
}

/**
 * The bundler's declarations with every top-level type exported where it is declared, in place
 * of its closing export list.
 */
function exportAll(raw: string, names: readonly string[]): { block: string; problems: string[] } {
  const problems: string[] = [];
  const block = raw
    .replace(/^export\s*(type\s*)?\{([^}]*)\};?[ \t]*\n?/gm, (_all, _type, list: string) => {
      for (const item of list.split(",").map((n) => n.trim())) {
        const [local, exported] = item.replace(/^type\s+/, "").split(/\s+as\s+/);
        if (exported && exported !== local)
          problems.push(
            `the bundler renamed ${exported} to ${local}, so two of the types it reaches share a name; rename one`,
          );
      }
      return "";
    })
    .replace(/^(type|interface)\s/gm, "export $1 ")
    .trim();
  for (const name of names)
    if (!new RegExp(`^export (type|interface) ${name.replace(/\$/g, "\\$")}\\b`, "m").test(block))
      problems.push(`${name} is not a type the generated block declares`);
  return { block, problems };
}

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/** The declarations of `imports` and of what they reach, bundled by tsdown from the state file's folder. */
async function bundleTypes(stateDir: string, imports: readonly Import[]): Promise<string> {
  const work = realpathSync(mkdtempSync(join(tmpdir(), "agents-contract-")));
  const realStateDir = real(stateDir);
  try {
    const entry = join(work, "contract.ts");
    writeFileSync(
      entry,
      imports
        .map(({ names, from }) => {
          const target = real(resolve(realStateDir, from));
          return `export type { ${names.join(", ")} } from ${JSON.stringify(target)};\n`;
        })
        .join(""),
    );
    // The generator (TypeScript Go) emits only for a file in the project its tsconfig names, and
    // emits empty types for one outside the `rootDir`, so the root is the file system's.
    writeFileSync(
      join(work, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          strict: true,
          skipLibCheck: true,
          allowImportingTsExtensions: true,
          types: [],
          rootDir: "/",
        },
        files: ["contract.ts"],
      }),
    );
    await build({
      config: false,
      cwd: work,
      entry: { contract: entry },
      outDir: join(work, "out"),
      format: "esm",
      platform: "neutral",
      dts: { dtsOnly: true },
      // A package's types stay an import, which the check refuses by its line: tsgo writes no
      // declarations for a file it reached through node_modules, and the bundle would fail on it.
      deps: { neverBundle: [/^[^./]/] },
      tsconfig: join(work, "tsconfig.json"),
      clean: false,
      // It warns that TypeScript Go is experimental, on every build.
      logLevel: "error",
    });
    // `.d.mts` or `.d.ts`, by what the folder's package.json would make of it: there is none.
    const out = readdirSync(join(work, "out")).find((f) => /^contract\.d\.[cm]?ts$/.test(f));
    if (!out) throw new Error("build: tsdown wrote no declarations for the contract");
    return readFileSync(join(work, "out", out), "utf8");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * The text of `dist/types.d.ts` for the state file `types` (relative to the plugin folder `dir`):
 * the file itself when it imports nothing, or else the generated block and the file less its
 * imports. Throws a `ContractError` naming each line validate would refuse.
 */
export async function contractOf(dir: string, path: string): Promise<string> {
  const file = join(dir, path);
  const types = relative(dir, file);
  const source = readFileSync(file, "utf8");
  const { imports, rest, problems } = stateImports(source);
  if (problems.length) throw new ContractError(types, problems);
  if (imports.length === 0) {
    const refused = checkContract(source);
    if (refused.length) throw new ContractError(types, refused);
    return source;
  }
  const raw = await bundleTypes(dirname(file), imports);
  const generated = exportAll(
    raw,
    imports.flatMap((i) => i.names),
  );
  if (generated.problems.length) throw new ContractError(types, generated.problems);
  const text = [
    `// The types ${types} imports, and what they reach: written by the build from the plugin's own files.`,
    generated.block,
    "",
    `// ${types}, less its imports.`,
    rest.replace(/^\n+/, ""),
  ].join("\n");
  const refused = checkContract(text);
  if (refused.length)
    throw new ContractError(
      `dist/types.d.ts (built from ${types} and the types it imports)`,
      refused,
    );
  return text;
}
