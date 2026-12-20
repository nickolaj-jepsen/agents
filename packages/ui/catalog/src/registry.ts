/**
 * Every story of the kit's components, by the package that owns it. The catalogue draws them all;
 * `turbo run kit-new` adds a component here. No host imports.
 */
import buttonsManifest from "@agents/kit-buttons/manifest.ts";
import { buttonStories } from "@agents/kit-buttons/stories.ts";
import cardManifest from "@agents/kit-card/manifest.ts";
import { cardStories } from "@agents/kit-card/stories.ts";
import frameManifest from "@agents/kit-frame/manifest.ts";
import { frameStories } from "@agents/kit-frame/stories.ts";
import listManifest from "@agents/kit-list/manifest.ts";
import { listStories } from "@agents/kit-list/stories.ts";
import detailManifest from "@agents/kit-detail/manifest.ts";
import { detailStories } from "@agents/kit-detail/stories.ts";
import fieldsManifest from "@agents/kit-fields/manifest.ts";
import { fieldsStories } from "@agents/kit-fields/stories.ts";
import proseManifest from "@agents/kit-prose/manifest.ts";
import { proseStories } from "@agents/kit-prose/stories.ts";
import sheetManifest from "@agents/kit-sheet/manifest.ts";
import { sheetStories } from "@agents/kit-sheet/stories.ts";
import noticeManifest from "@agents/kit-notice/manifest.ts";
import { noticeLineStories } from "@agents/kit-notice/stories.ts";
import bandManifest from "@agents/kit-band/manifest.ts";
import { statusBandStories } from "@agents/kit-band/stories.ts";
import imageManifest from "@agents/kit-image/manifest.ts";
import { imageStories } from "@agents/kit-image/stories.ts";
import type { ComponentV2 } from "@agents/kit-core/manifest.ts";
import type { KitStory, StageExt, Story } from "@agents/kit-core/stories.ts";
import { foundationStories } from "./foundation.ts";
import { drawnOn } from "./schema2.ts";
import { scrollOf, terminal2 } from "./terminal2.ts";

/**
 * Every component's manifest and stories, registered once in display order.
 */
const components: readonly { manifest: ComponentV2; stories: readonly Story[] }[] = [
  { manifest: cardManifest, stories: cardStories as Story[] },
  { manifest: buttonsManifest, stories: buttonStories as Story[] },
  { manifest: frameManifest, stories: frameStories as Story[] },
  { manifest: listManifest, stories: listStories as Story[] },
  { manifest: detailManifest, stories: detailStories as Story[] },
  { manifest: fieldsManifest, stories: fieldsStories as Story[] },
  { manifest: proseManifest, stories: proseStories as Story[] },
  { manifest: sheetManifest, stories: sheetStories as Story[] },
  { manifest: noticeManifest, stories: noticeLineStories as Story[] },
  { manifest: bandManifest, stories: statusBandStories as Story[] },
  { manifest: imageManifest, stories: imageStories as Story[] },
];

/**
 * The stories of components on schema 2: plain data (`<component>/src/stories.ts`), drawn by every
 * surface the manifest says (`terminal2.ts` for the terminals, `adapters.tsx` for the graphical
 * clients).
 */
export const kitStories2: Story[] = components.flatMap((c) => c.stories);

/** Attach the manifest-derived surfaces and the terminal drawing to the data story. */
const asKit = (manifest: ComponentV2, s: Story): KitStory => {
  const t = (s.ext?.terminal ?? {}) as StageExt;
  return {
    component: s.component,
    state: s.state,
    about: s.about,
    settings: s.settings,
    extreme: t.extreme,
    ...(s.isLive ? { isLive: true as const } : {}),
    width: t.stage,
    surfaces: drawnOn(manifest, `${s.component}/${s.state}`),
    lines: (width) => terminal2[s.component]?.(s, width) ?? [],
    scroll: scrollOf(s),
  };
};

export const kitStories: KitStory[] = components.flatMap(({ manifest, stories }) =>
  stories.map((s) => asKit(manifest, s)),
);

/**
 * What the Claude catalogue mod draws: the kit's stories, and the design foundation's, which are
 * not a component's and have no snapshot of their own.
 */
export const catalogueStories: KitStory[] = [...kitStories, ...foundationStories];
