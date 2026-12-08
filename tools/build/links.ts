// The relative links of the guides: each one names a file that exists, and a `#fragment` names a
// heading in it. The site renders the same headings with the same ids (github-slugger's rule), so a
// link that passes here lands on the site and on GitHub. links.spec.ts runs it over the repo.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, posix } from "node:path";
import { git } from "./git.ts";

/** The id a heading gets: lower case, no punctuation but `-` and `_`, spaces as hyphens. */
export function slug(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*~]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, "")
    .replace(/ /g, "-");
}

/** The lines of a document with the fenced code blanked out. */
function prose(text: string): string[] {
  let fence: string | undefined;
  return text.split("\n").map((line) => {
    const m = /^\s*(`{3,}|~{3,})/.exec(line);
    if (m) {
      if (!fence) fence = m[1]![0]!;
      else if (m[1]![0] === fence) fence = undefined;
      return "";
    }
    return fence ? "" : line;
  });
}

/** The ids of a document's headings, a repeated one numbered the way the site numbers it. */
export function headingIds(text: string): Set<string> {
  const ids = new Set<string>();
  const seen = new Map<string, number>();
  for (const line of prose(text)) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const base = slug(m[1]!);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const id = n ? `${base}-${n}` : base;
    ids.add(id);
  }
  return ids;
}

/** The link targets a document writes, outside code. */
export function linkTargets(text: string): string[] {
  const out: string[] = [];
  for (const raw of prose(text)) {
    const line = raw.replace(/`[^`]*`/g, "x");
    for (const m of line.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g))
      out.push(m[1]!);
    const def = /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/.exec(line);
    if (def) out.push(def[1]!);
  }
  return out;
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type Broken = { file: string; target: string; why: string };

/**
 * The links of `file` (a repo path) that do not resolve. `from` is the path they are written
 * relative to when it is not the file's own (the root README's inputs are written for the root).
 * A link is checked when `only` accepts the path it lands on.
 */
export function brokenLinks(
  root: string,
  file: string,
  opts: { from?: string; only?: (resolved: string) => boolean } = {},
): Broken[] {
  let text: string;
  try {
    text = readFileSync(join(root, file), "utf8");
  } catch (e) {
    return [{ file, target: "", why: `cannot read ${file}: ${reason(e)}` }];
  }
  const base = posix.dirname(opts.from ?? file);
  const cache = new Map<string, Set<string>>();
  // The headings of `path`, or undefined when it cannot be read (a symlink to a folder or to nothing).
  const idsOf = (path: string) => {
    let ids = cache.get(path);
    if (!ids) {
      try {
        ids = headingIds(path === file ? text : readFileSync(join(root, path), "utf8"));
      } catch {
        return undefined;
      }
      cache.set(path, ids);
    }
    return ids;
  };
  const broken: Broken[] = [];
  for (const target of linkTargets(text)) {
    if (/^[a-z][a-z+.-]*:|^\/\//i.test(target)) continue;
    const hash = target.indexOf("#");
    const path = hash === -1 ? target : target.slice(0, hash);
    const frag = hash === -1 ? "" : target.slice(hash);
    let decoded: string;
    let id: string;
    try {
      decoded = decodeURI(path);
      id = decodeURI(frag.slice(1));
    } catch {
      broken.push({ file, target, why: "malformed % escape" });
      continue;
    }
    const resolved = path === "" ? file : normalize(posix.join(base, decoded)).replace(/\/$/, "");
    if (opts.only && !opts.only(resolved)) continue;
    const abs = join(root, resolved);
    if (resolved.startsWith("..") || !existsSync(abs)) {
      broken.push({ file, target, why: `no file ${resolved}` });
      continue;
    }
    if (!id || !resolved.endsWith(".md") || !statSync(abs).isFile()) continue;
    const ids = idsOf(resolved);
    if (!ids) broken.push({ file, target, why: `cannot read ${resolved}` });
    else if (!ids.has(id))
      broken.push({ file, target, why: `no heading #${frag.slice(1)} in ${resolved}` });
  }
  return broken;
}

/** The tracked (and new, unignored) Markdown files of the checkout. */
export function markdownFiles(root: string): string[] {
  return git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "*.md"])
    .split("\0")
    .filter((f) => f && existsSync(join(root, f)));
}

/**
 * Every broken link of the guides (`docs/*.md`, `AGENTS.md`), and of any other Markdown that links
 * into `docs/`.
 */
export function brokenGuideLinks(root: string): Broken[] {
  const out: Broken[] = [];
  for (const file of markdownFiles(root)) {
    const guide = file === "AGENTS.md" || (dirname(file) === "docs" && !file.startsWith("docs/_"));
    // docs/_intro.md and docs/_install.md are written for the root README they feed.
    const from = file.startsWith("docs/_") ? "README.md" : undefined;
    out.push(
      ...brokenLinks(root, file, {
        ...(from ? { from } : {}),
        ...(guide ? {} : { only: (p: string) => p === "docs" || p.startsWith("docs/") }),
      }),
    );
  }
  return out;
}
