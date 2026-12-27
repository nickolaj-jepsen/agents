/**
 * The UI kit's catalogue for the /dev/components/ pages: the `components` collection (see
 * `src/loaders/kit.ts`: the catalogue's model joined with the crops each kit package's `media` task
 * leaves in the package's `media/`, and the VS Code pictures of its `media:vscode`).
 */
import { getCollection } from "astro:content";
import type { ComponentModel, StoryModel } from "../../../../packages/ui/catalog/src/model.ts";
import type { Harness } from "../../../../packages/ui/core/src/manifest.ts";
import type { Layout } from "../../../../packages/ui/catalog/src/crops.ts";
import { href, mediaUrl } from "./content.ts";

export type { Harness };
/** Claude Code first, as everywhere on the site; the columns and the switch follow it. */
export const HARNESSES: Harness[] = ["claude", "pi"];

/** One render of a story: the terminal size it was drawn at, and the crop's URL and pixels. */
export type Shot = { w: number; h: number; src: string; width: number; height: number };
/** A story in VS Code, its pane docked beside a wide window or above a narrow one's prompt. */
export type GuiShot = { src: string; width: number; height: number };
export type Story = StoryModel & {
  shots: Partial<Record<Harness, Shot[]>>;
  gui: Partial<Record<Layout, GuiShot>>;
};
export type Component = Omit<ComponentModel, "stories"> & { stories: Story[] };

/** The kit's components in the order of the catalogue, with each story's renders at their URLs, smallest first. */
export async function getComponents(): Promise<Component[]> {
  const entries = await getCollection("components");
  return entries
    .map((e) => e.data)
    .sort((a, b) => a.position - b.position)
    .map((c) => ({
      ...c,
      stories: c.stories.map((s) => ({
        ...s,
        shots: Object.fromEntries(
          HARNESSES.map((h) => [
            h,
            (s.shots[h] ?? [])
              .map(({ png, ...shot }): Shot => ({ ...shot, src: mediaUrl(png) }))
              .sort((a, b) => a.w - b.w || a.h - b.h),
          ]),
        ) as Story["shots"],
        gui: Object.fromEntries(
          Object.entries(s.gui).map(([k, { png, ...p }]) => [k, { ...p, src: mediaUrl(png) }]),
        ) as Story["gui"],
      })),
    }));
}

/** The pictures of a story in VS Code, wide first. */
export const guiShots = (s: Story) =>
  (["wide", "narrow"] as const).flatMap((l) => (s.gui[l] ? [{ layout: l, ...s.gui[l] }] : []));
export const LAYOUT_LABEL: Record<Layout, string> = { wide: "Wide window", narrow: "Narrow pane" };
/**
 * From how many columns a terminal size stands for the wide window: Claude Code docks a pane
 * beside the transcript from there (`packages/ui/catalog/src/e2e/claude.ts`), as VS Code does beside
 * a wide window. Below it, the pane sits above the prompt in both.
 */
export const WIDE_FROM = 110;

/** The overview is `/dev/`; a component has a page; a story is an anchor on it. */
export const catalogHref = (c?: Component) => href(c ? `dev/components/${c.id}/` : "dev/");

export const storyAnchor = (s: Story) => `s-${s.state}`;

/** The size of a terminal, columns by rows. */
export type Size = { w: number; h: number };
export const sizeKey = (s: Size) => `${s.w}x${s.h}`;
export const sizeLabel = (s: Size) => `${s.w}×${s.h}`;

/** Every terminal size the stories were drawn at, narrowest first. */
export function sizesOf(stories: Story[]): Size[] {
  const shots = stories.flatMap((s) => HARNESSES.flatMap((h) => s.shots[h] ?? []));
  return [...new Map(shots.map(({ w, h }) => [sizeKey({ w, h }), { w, h }])).values()].sort(
    (a, b) => a.w - b.w || a.h - b.h,
  );
}

/** What the harnesses say of the same thing: once without a harness when they agree, or else each its own. */
export function perHarness<T>(of: (h: Harness) => T): { h?: Harness; it: T }[] {
  const all = HARNESSES.map((h) => ({ h, it: of(h) }));
  const [first, ...rest] = all.map(({ it }) => JSON.stringify(it));
  return rest.every((it) => it === first) ? [{ it: all[0]!.it }] : all;
}

/** Whether a harness draws the story at all: one only the graphical clients draw is in neither terminal. */
export const drawsIn = (s: Story, h: Harness) => s.by[h] !== undefined || !s.isGui;

export const differs = (f: Component["features"][number]) =>
  f.support.pi.status !== f.support.claude.status;

/** Why a harness shows no render of a story, as Markdown. */
export function whyNot(c: Component, s: Story, h: Harness): string {
  if (c.impl[h].state === "none") return `not possible: ${s.missing[h] ?? c.impl[h].reason ?? ""}`;
  if (!s.by[h]) return s.missing[h] ? `no terminal drawing: ${s.missing[h]}` : "no story yet";
  return "no render yet (`pnpm turbo run media`)";
}
