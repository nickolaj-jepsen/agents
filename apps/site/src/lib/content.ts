/**
 * The repo's content for the pages, from the collections `src/content.config.ts` declares (loaded
 * from the sources by `src/loaders/content.ts`), plus the URLs the pages link with. Read when a page
 * renders, so `astro dev` shows an edited README on the next request.
 */
import { getCollection, getEntry } from "astro:content";
import type {
  Bundle,
  Category,
  Content,
  Doc,
  Plugin,
  RoamPlugin,
  Section,
  Skill,
} from "../../../../tools/build/content.ts";
import { HARNESS, type Harness } from "./harness.ts";
import { servedAt } from "./media.ts";

export { HARNESS, type Harness };
export type { Bundle, Content, Doc, Plugin, RoamPlugin, Section, Skill };

/** The model, put together from its collections, in the order the loaders keep them. */
export async function content(): Promise<Content> {
  const [site, plugins, skills, bundles, roam, categories, docs] = await Promise.all([
    getEntry("site", "site"),
    getCollection("plugins"),
    getCollection("skills"),
    getCollection("bundles"),
    getCollection("roam"),
    getCollection("categories"),
    getCollection("docs"),
  ]);
  const sorted = <D extends { position: number }>(entries: { data: D }[]): D[] =>
    entries.map((e) => e.data).sort((a, b) => a.position - b.position);
  const all = sorted(skills);
  const byName = new Map(all.map((s) => [s.name, s]));
  return {
    ...site!.data,
    plugins: sorted(plugins),
    skills: all,
    bundles: sorted(bundles),
    roam: sorted(roam),
    categories: sorted(categories).map((c): Category => ({
      ...c,
      skills: c.skills.map((n) => byName.get(n)!),
    })),
    docs: sorted(docs),
  };
}

import type { SkillFile } from "../loaders/content.ts";

export type { SkillFile };

/** The skill files that have a page of their own, in the order the skills list them. */
export async function skillFiles(): Promise<SkillFile[]> {
  return (await getCollection("files")).map((e) => e.data).sort((a, b) => a.position - b.position);
}

// The constants of the model are the same in every build, so they are read once.
const { meta } = (await getEntry("site", "site"))!.data;

export const REPO_URL = meta.repoUrl;
export const IN_PROGRESS = meta.inProgress;
export const CLAUDE_CODE = meta.claudeCode;
/** The repo's own licence, which covers every unit that carries none of its own. */
export const LICENSE = meta.license;

const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");

/** A site path (`plugins/answer/`) as a URL under the base (`/agents/plugins/answer/`). */
export const href = (path = ""): string => base + path.replace(/^\//, "");

/** A recording's repo path (`plugins/answer/media/demo.mp4`) as its URL. */
export function mediaUrl(path: string): string {
  const served = servedAt(path);
  if (!served) throw new Error(`${path} is in no package's media folder`);
  return href(served);
}

export const pluginHref = (name: string) => href(`plugins/${name}/`);
export const skillHref = (name: string) => href(`skills/${name}/`);
/** The page of one of a skill's files, its path under the skill's folder kept whole. */
export const skillFileHref = (name: string, path: string) => href(`skills/${name}/${path}/`);
export const bundleHref = (name: string) => href(`bundles/${name}/`);
export const roamHref = (folder: string) => href(`roam/${folder}/`);
export const docHref = (slug: string) => href(`dev/${slug}/`);

/** A repo path on GitHub: `tree` for a folder (trailing slash or none given), else `blob`. */
export function github(path: string, folder = path.endsWith("/")): string {
  return `${REPO_URL}/${folder ? "tree" : "blob"}/main/${path.replace(/\/$/, "")}`;
}

/** Where Claude Code is shown: its terminal, or its VS Code extension. */
export const SURFACE = { terminal: "Terminal", vscode: "VS Code" } as const;
export type Surface = keyof typeof SURFACE;

export function harnesses(p: Plugin): Harness[] {
  return (["claude", "pi", "agy"] as const).filter((h) => p.harness[h]);
}

/** The body less a first paragraph that only repeats the tagline. */
export function bodyAfterTagline(p: { body: string; tagline: string }): string {
  const squash = (s: string) => s.replace(/\s+/g, " ").trim();
  const [first, ...rest] = p.body.split(/\n\s*\n/);
  return first !== undefined && squash(first) === squash(p.tagline) ? rest.join("\n\n") : p.body;
}

/** A plugin's stills in a terminal: what it is known by, never a VS Code one. */
const terminalStills = (p: Plugin) => p.media?.stills.filter((s) => s.surface === "terminal") ?? [];

/** The picture a plugin is known by: its first demo's poster, else its first terminal still. */
export function posterOf(p: Plugin): { src: string; width: number; height: number } | undefined {
  const v = p.media?.videos[0];
  if (v) return { src: mediaUrl(v.poster), width: v.width, height: v.height };
  const s = terminalStills(p)[0];
  return s && { src: mediaUrl(s.png), width: s.width, height: s.height };
}

/**
 * A plugin's pictures for the home page, one per harness that has media: the one it is known by
 * first (`posterOf`), so a visitor who has chosen a harness there sees that harness's.
 */
export function postersOf(p: Plugin): { h: Harness; src: string; width: number; height: number }[] {
  const out = harnesses(p).flatMap((h) => {
    const v = p.media?.videos.find((m) => m.harness === h);
    const s = terminalStills(p).find((m) => m.harness === h);
    const m = v ? { src: v.poster, ...v } : s && { src: s.png, ...s };
    return m ? [{ h, src: mediaUrl(m.src), width: m.width, height: m.height }] : [];
  });
  const first = p.media?.videos[0]?.harness ?? terminalStills(p)[0]?.harness;
  return out.sort((a, b) => Number(b.h === first) - Number(a.h === first));
}

/** A plugin's install commands, one per harness, for the install control. */
export const pluginInstall = (p: Plugin) =>
  harnesses(p)
    .filter((h) => p.install[h])
    .map((h) => ({ h, label: HARNESS[h], command: p.install[h]! }));

/**
 * What a plugin needs, as markdown that reads after "Needs": its README's `requires`, then the
 * lowest Claude Code its manifest takes. That one is Claude's alone, so it carries the harness.
 */
export const pluginNeeds = (p: Plugin): { h?: Harness; text: string }[] => [
  ...p.requires.map((text) => ({ text })),
  ...(p.install.claude
    ? [{ h: "claude" as const, text: `Claude Code ${CLAUDE_CODE} or later` }]
    : []),
];

/** Said under a Claude install: the version Claude Code keeps, and what CI checks that it doesn't. */
export const CLAUDE_NOTE = (version: string) =>
  `Claude Code keeps version ${version} until a release changes it. It is checked against the Claude Code version this repo pins, so a newer Claude Code can break it before the next check.`;

/** Said under a pi install: pi runs a package from the folder it was installed from. */
const PI_NOTE =
  "pi runs it from that folder, so keep it. Run the command again to update everything installed from there.";

/**
 * Said under a pi install from npm, for whoever installed the plugin before it was there. The folder
 * is not named: one installed before a rename has the old name.
 */
const NPM_NOTE =
  "If <code>pi list</code> shows a copy of it under <code>~/.nickolaj-agents</code>, run <code>pi remove</code> with that path first: pi would load both.";

/** The same, for a page's header: a command carries its note under it. */
export const pluginWays = (p: Plugin) =>
  pluginInstall(p).map((w) => ({
    ...w,
    note: {
      claude: CLAUDE_NOTE(p.version),
      pi: p.npm ? NPM_NOTE : PI_NOTE,
      agy: undefined,
    }[w.h],
  }));

/**
 * Said under a bundle's install with the skills CLI. pi had a command of its own here, which
 * installed the bundle for every project from a clone: that copy stays until it is removed.
 */
const BUNDLE_NOTE =
  "Installs into the current project; add <code>-g</code> to have it in every project. If <code>pi list</code> shows a copy of it under <code>~/.nickolaj-agents</code>, run <code>pi remove</code> with that path first: pi would find each skill twice.";

/**
 * A bundle's install: one command per way, each labelled. The skills CLI's is the one for pi, so it
 * is what a visitor who chose pi sees first.
 */
export const bundleInstall = (
  b: Bundle,
): { h?: Harness; label: string; command: string; note?: string }[] => [
  { h: "claude", label: "Claude Code", command: b.install.claude },
  { h: "pi", label: "pi and other agents", command: b.install.skills, note: BUNDLE_NOTE },
];

/** A skill's install: one command, and the other ways behind "Other ways to install". */
export const skillInstall = (s: Skill) => ({
  commands: s.install.map((command) => ({ command })),
  more: [
    { label: "This version", command: s.pinnedInstall },
    { label: "Every skill", command: meta.everySkill.skills },
    { label: "Every skill, as a Claude Code plugin", command: meta.everySkill.claude },
  ],
});
