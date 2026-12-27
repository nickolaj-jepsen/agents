/**
 * Markdown from the repo's sources to HTML, drawn by Fireproof: put it in a `MarkdownProse`, or a line of it where a
 * component takes markup. Every relative link is resolved against the file it came from. A link to a plugin, a skill, one
 * of a skill's own files or a doc lands on its page here; anything else in the repo goes to GitHub, so nothing 404s.
 */
import { posix } from "node:path";
import { rehypeHeadingIds, unified } from "@astrojs/markdown-remark";
import { type Highlight, rehypeFireproof } from "@fireproofed/design/rehype";
import { fireproof, highlighter } from "@fireproofed/design/shiki";
import { createHighlighter } from "shiki";
import { servedAt } from "./media.ts";
import {
  content,
  docHref,
  github,
  href,
  mediaUrl,
  pluginHref,
  roamHref,
  skillFileHref,
  skillFiles,
  skillHref,
} from "./content.ts";

const SITE = "https://nickolaj-jepsen.github.io/agents/";
const RAW = "https://raw.githubusercontent.com/nickolaj-jepsen/agents/main/";

/** The names a link may land on, read before each render: a link to a plugin, skill or doc lands on its page. */
let known = {
  plugins: new Set<string>(),
  skills: new Set<string>(),
  docs: new Set<string>(),
  roam: new Set<string>(),
  /** The skill files with a page of their own, as repo paths. */
  files: new Set<string>(),
};

async function readKnown(): Promise<void> {
  const [c, files] = await Promise.all([content(), skillFiles()]);
  known = {
    plugins: new Set(c.plugins.map((p) => p.name)),
    skills: new Set(c.skills.map((s) => s.name)),
    docs: new Set(c.docs.map((d) => d.slug)),
    roam: new Set(c.roam.map((r) => r.folder)),
    files: new Set(files.map((f) => `skills/${f.skill}/${f.path}`)),
  };
}

/** Where a link written in the repo file `from` should go on the site. */
export function resolveLink(target: string, from: string, image = false): string {
  if (target.startsWith(SITE)) return href(target.slice(SITE.length));
  if (/^[a-z][a-z+.-]*:|^#|^\/\//i.test(target)) return target;
  const [path = "", hash = ""] = target.split(/(?=#)/);
  const folder = path.endsWith("/") || path === "";
  const resolved = posix.normalize(posix.join(posix.dirname(from), path)).replace(/\/$/, "");
  if (image) return servedAt(resolved) ? mediaUrl(resolved) : RAW + resolved;
  let m = /^plugins\/([^/]+)(?:\/README\.md)?$/.exec(resolved);
  if (m && known.plugins.has(m[1]!)) return pluginHref(m[1]!) + hash;
  m = /^skills\/([^/]+)(?:\/SKILL\.md)?$/.exec(resolved);
  if (m && known.skills.has(m[1]!)) return skillHref(m[1]!) + hash;
  m = /^skills\/([^/]+)\/(.+)$/.exec(resolved);
  if (m && known.files.has(resolved)) return skillFileHref(m[1]!, m[2]!) + hash;
  m = /^roam\/([^/]+)(?:\/README\.md)?$/.exec(resolved);
  if (m && known.roam.has(m[1]!)) return roamHref(m[1]!) + hash;
  m = /^docs\/([^/_][^/]*)\.md$/.exec(resolved);
  if (m && known.docs.has(m[1]!)) return docHref(m[1]!) + hash;
  if (resolved === "README.md" || resolved === ".") return href() + hash;
  return github(resolved, folder || !posix.extname(resolved)) + hash;
}

const shiki = await createHighlighter({
  themes: [fireproof],
  // prettier-ignore
  langs: ["bash", "html", "js", "json", "lua", "markdown", "nix", "python", "toml", "ts", "tsx", "yaml"],
});
const colors = highlighter(shiki);
const unknown = new Set<string>();

/** Colors code, for a `Code` as well as for Markdown. A language that isn't in the list above stays plain. */
export const highlight: Highlight = (code, lang) => {
  const lines = colors(code, lang);
  if (!lines && !unknown.has(lang)) {
    unknown.add(lang);
    console.warn(`code in ${lang} has no colors: add it to langs in src/lib/markdown.ts`);
  }
  return lines;
};

/** The language a source file is highlighted as, by its extension; none for one that isn't known. */
const LANG: Record<string, string> = {
  py: "python",
  sh: "bash",
  js: "js",
  mjs: "js",
  ts: "ts",
  json: "json",
  toml: "toml",
  yaml: "yaml",
  yml: "yaml",
};
export const langOf = (path: string): string | undefined =>
  LANG[posix.extname(path).slice(1).toLowerCase()];

/**
 * The lines of a shell listing without the comments after the commands, or nothing when it has none or can't be told. A
 * shell that is typed into, such as zsh, takes `# text` for words of the command. A `#` in quotes, in an address or in
 * `.#name` starts no comment, and a line that is only a comment stays.
 */
export function withoutComments(text: string): string | undefined {
  // What is quoted comes first, so that a # in it is passed over.
  const PART = /(^[ \t]*#.*|'[^']*'|"(?:\\[^]|[^"\\])*"|\\[^])|[ \t]+#(?=\s|$).*/gm;
  const commands = text.replace(PART, (_, kept: string | undefined) => kept ?? "");
  // A quote that never closes, or lines for a program to read: what a # is there, only the shell can tell.
  if (/['"]|<</.test(text.replace(PART, ""))) return undefined;
  return commands === text ? undefined : commands;
}

type Node = {
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
  value?: string;
};
const SHELL = new Set(["bash", "sh", "shell", "zsh"]);
const textOf = (node?: Node): string => node?.value ?? (node?.children ?? []).map(textOf).join("");
const isA = (node: Node, name: string): boolean =>
  [node.properties?.className ?? []].flat().includes(name);
const find = (node: Node, name: string): Node | undefined => {
  for (const kid of node.children ?? []) {
    const found = isA(kid, name) ? kid : find(kid, name);
    if (found) return found;
  }
  return undefined;
};

/** Gives the copy button of a shell listing its commands alone. A button with a value copies that, and not what shows. */
function rehypeCommandsOnly() {
  const walk = (node: Node): void => {
    const shell = isA(node, "fp-code") && SHELL.has(textOf(find(node, "fp-code-name")));
    if (!shell && !isA(node, "fp-command")) return node.children?.forEach(walk);
    const button = find(node, "fp-copy");
    const shown = find(node, "fp-command-text") ?? find(node, "fp-code-body");
    const commands = withoutComments(textOf(shown));
    if (button && commands) button.properties = { ...button.properties, dataFpCopy: commands };
  };
  return (tree: object): void => walk(tree);
}

/** The level a `##` gets: 3 where the text stands under a heading of the page. */
type Level = 2 | 3 | 4;
const renderers = new Map<string, Promise<{ render: (md: string) => Promise<{ code: string }> }>>();

function rendererFor(file: string, level: Level) {
  const key = `${level} ${file}`;
  let r = renderers.get(key);
  if (!r) {
    const urlTransform = (url: string, key: "href" | "src") =>
      resolveLink(url, file, key === "src");
    r = unified({
      rehypePlugins: [
        // Before the links get words for a screen reader, which would end up in the id.
        rehypeHeadingIds,
        [rehypeFireproof, { highlight, level, urlTransform }],
        rehypeCommandsOnly,
      ],
      smartypants: true,
    }).createRenderer({ syntaxHighlight: false });
    renderers.set(key, r);
  }
  return r;
}

/** `md` as HTML; `file` is the repo path it was read from, for its relative links. */
export async function renderMarkdown(md: string, file: string, level: Level = 2): Promise<string> {
  await readKnown();
  return (await (await rendererFor(file, level)).render(md)).code;
}

/** One line of markdown (a credit, a requirement) as inline HTML, without the paragraph. */
export async function renderInline(md: string, file: string): Promise<string> {
  return (await renderMarkdown(md, file)).trim().replace(/^<p>([\s\S]*)<\/p>$/, "$1");
}
