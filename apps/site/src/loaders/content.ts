/**
 * The repo's content as collections, read from the sources by `tools/build/content.ts`, the
 * model the README generator reads too: the plugins (an app's package.json and README), skills,
 * bundles, Pi Roam plugins, docs, the discovery index (products.json) and the media manifests the recorders leave in each plugin's `media/`.
 * One loader per collection; each reads the model whole and keeps its part. Nothing here fails a
 * build for missing media: it is warned about, and the pages show what there is.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Loader } from "astro/loaders";
import { type Content, loadContent, repoRoot } from "../../../../tools/build/content.ts";
import { put } from "./sync.ts";

export type Part =
  | "plugins"
  | "skills"
  | "bundles"
  | "roam"
  | "categories"
  | "docs"
  | "site"
  | "files";

type Entries = Map<string, Record<string, unknown>>;

/** A file of a skill that has a page of its own on the site. */
export type SkillFile = {
  /** The skill it belongs to. */
  skill: string;
  /** Its path under the skill's folder. */
  path: string;
  text: string;
};

/** The largest file that gets a page: beyond it a page is no way to read one. */
const PAGE_BYTES = 200_000;

/**
 * Whether a skill's file is the skill's own writing. Another project's manual or library carried in
 * the folder (`upstream/`, `vendor/`) is for the agent to read there, not for this site to
 * republish; a dotfile says nothing a reader came for.
 */
const own = (path: string): boolean =>
  !path.split("/").some((part) => part === "upstream" || part === "vendor" || part.startsWith("."));

/**
 * The files that get a page: a skill's own text files of a readable size. The rest of a skill's
 * files stay links to GitHub.
 */
function skillFiles(c: Content): Entries {
  const entries: Entries = new Map();
  for (const s of c.skills)
    for (const path of s.files) {
      if (!own(path)) continue;
      const bytes = readFileSync(join(repoRoot, s.path, path));
      if (bytes.length > PAGE_BYTES || bytes.includes(0)) continue;
      const file: SkillFile = { skill: s.name, path, text: bytes.toString("utf8") };
      entries.set(`${s.name}/${path}`, file);
    }
  return entries;
}

const parts: Record<Part, (c: Content) => Entries> = {
  plugins: (c) => new Map(c.plugins.map((p) => [p.name, { ...p }])),
  skills: (c) => new Map(c.skills.map((s) => [s.name, { ...s }])),
  bundles: (c) => new Map(c.bundles.map((b) => [b.name, { ...b }])),
  roam: (c) => new Map(c.roam.map((r) => [r.folder, { ...r }])),
  // A category names its skills, in the order the home page lists them.
  categories: (c) =>
    new Map(
      c.categories.map((cat) => [
        cat.slug,
        { ...cat, skills: cat.skills.map((s) => s.name) } as Record<string, unknown>,
      ]),
    ),
  docs: (c) => new Map(c.docs.map((d) => [d.slug, { ...d }])),
  site: (c) => new Map([["site", { meta: c.meta, intro: c.intro, install: c.install }]]),
  files: skillFiles,
};

/** The files of the sources the model reads, as paths under the checkout. */
const sources = [
  /^plugins\/[^/]+\/(package\.json|README\.md|CHANGELOG\.md)$/,
  /^plugins\/[^/]+\/media\/media(-vscode)?\.json$/,
  /^skills\//,
  /^bundles\//,
  /^roam\/[^/]+\/(plugin\.json|README\.md|CHANGELOG\.md)$/,
  /^docs\/[^/]+\.md$/,
  /^products\.json$/,
];

// Share one loaded model across all 8 collection loaders during a build and reload cycle.
let cachedContent: Content | undefined;
let warned = false;
const loaders = new Set<() => Promise<void>>();
let sharedReloadTimer: ReturnType<typeof setTimeout> | undefined;
let watching = false;

function getContent(): Content {
  if (!cachedContent) cachedContent = loadContent(repoRoot);
  return cachedContent;
}

export function contentLoader(part: Part): Loader {
  return {
    name: `agents-content:${part}`,
    async load(ctx) {
      const apply = async () => {
        const content = getContent();
        put(ctx, parts[part](content));
        if (part === "plugins" && !warned) {
          warned = true;
          warnAboutMedia(content, ctx.logger.warn.bind(ctx.logger));
        }
      };
      loaders.add(apply);
      await apply();
      if (!ctx.watcher || watching) return;
      watching = true;
      const dirs = ["plugins", "skills", "bundles", "roam", "docs", "products.json"].map((d) =>
        join(repoRoot, d),
      );
      ctx.watcher.add(dirs);
      const changed = (file: string) => {
        const rel = relative(repoRoot, file);
        if (!sources.some((re) => re.test(rel))) return;
        clearTimeout(sharedReloadTimer);
        sharedReloadTimer = setTimeout(() => {
          cachedContent = undefined;
          warned = false;
          for (const reload of loaders)
            reload().catch((e: unknown) =>
              ctx.logger.error(e instanceof Error ? e.message : String(e)),
            );
        }, 60);
      };
      for (const event of ["add", "change", "unlink"] as const) ctx.watcher.on(event, changed);
    },
  };
}

/** A manifest lists files the recorder wrote; one that is not there is a recording that did not run to the end. */
function warnAboutMedia(content: Content, warn: (message: string) => void): void {
  const bare: string[] = [];
  for (const p of content.plugins) {
    if (!p.media) {
      bare.push(p.name);
      continue;
    }
    const files = [
      ...p.media.videos.flatMap((v) => [v.mp4, v.poster]),
      ...p.media.stills.map((s) => s.png),
    ];
    for (const file of files)
      if (!existsSync(join(repoRoot, file)))
        warn(
          `${p.name}: its media manifest lists ${file}, which is not there (pnpm turbo run media)`,
        );
  }
  if (bare.length > 0)
    warn(
      `no media for ${bare.join(", ")}: their pages show none (pnpm turbo run media records it)`,
    );
}
