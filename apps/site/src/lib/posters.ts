/**
 * The home page's pictures: a plugin's poster, cut to the part that shows the plugin (its pane, form, menu or draft) and
 * shown at its own size, so the terminal text stays readable in a tile. A plugin or harness with no entry shows the top
 * left of its poster, as much as the tile holds, and `uncut` says so, for the build to name it.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { root } from "astro:config/server";
import { harnesses, href, type Plugin } from "./content.ts";
import type { Harness } from "./harness.ts";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Crop {
  /** A still in the plugin's media folder to use instead of the video's poster. */
  still?: string;
  /** The part to show, in the source image's pixels. */
  rect: Rect;
}

/** The inside of a tile's frame on a wide screen, where a cut as large as this fills it pixel for pixel. */
export const FRAME = { w: 594, h: 276 };

/**
 * In source pixels, where a terminal's cell is 10 by 21 and its first one starts at 16, 15. So a crop from x 2 leaves
 * some ground before the text and ends between 2 letters. One that is smaller than the frame stands in the middle of it,
 * and one that is larger is made smaller. Check the crops on the home page after rerecording a demo.
 */
const R = (x: number, y: number, w = FRAME.w, h = FRAME.h): Rect => ({ x, y, w, h });
const CROPS: Record<string, Partial<Record<Harness, Crop>>> = {
  // The review: the answers so far above the prompt, and the form that fills it, up to a whole key.
  answer: { claude: { rect: R(2, 372, 554) }, pi: { rect: R(2, 386, 518, 246) } },
  // The task's result as `bg_wait` returns it, and the top of the completion message under it.
  bg: { pi: { rect: R(2, 106) } },
  // The peer's message with its reply address, and `list_agents` under it.
  "claude-peers": { pi: { rect: R(2, 157, 634, 250) } },
  // The first message and `/program-resume` below it: the command the terminal holds, up to its flags, and the directory.
  "program-resume": { claude: { rect: R(2, 129, 844, 236) } },
  // The border is as wide as the terminal, so the still from a narrow one holds it whole: the name,
  // the chips and the share of the window, under the reply that filled it.
  "prompt-frame": { pi: { still: "narrow.png", rect: R(4, 146, 664, 260) } },
  // The poster is pi's empty startup screen; the still has the stashed-draft line beside the editor.
  // A short crop, centred in the frame, so it is the stash and the editor and not black.
  "claude-commands": { pi: { still: "stashed.png", rect: R(2, 595, 644, 140) } },
  // Panes start at their own left rule (x 680), so no neighbouring pane shows; pi's sidebar starts
  // at its own (x 660), with nothing but the empty transcript to its left. Claude's ends under
  // the card the keyboard is on, which is two rows and would be cut through at the default height.
  docfix: {
    claude: { rect: R(686, 32, 540, 284) },
    pi: { still: "pi.png", rect: R(666, 6, 566, 250) },
  },
  // pi's session picker, with the name as its only row, over the footer that shows it too.
  "auto-name": { pi: { rect: R(2, 484, 634, 258) } },
  // The search and its first 2 results, down to a whole line.
  exa: { pi: { rect: R(2, 57, 634, 294) } },
  // The line is as wide as the terminal too: the narrow stills hold it whole, under a reply.
  footer: {
    claude: { still: "narrow.png", rect: R(4, 102, 664, 308) },
    pi: { still: "pi-narrow.png", rect: R(4, 0, 664, 284) },
  },
  // Herdr's window: the sidebar with the popup over it, down to the last answer, and pi's agents in the sidebar.
  "herdr-bridge": {
    claude: { rect: R(0, 86, 667, 310) },
    pi: { rect: R(0, 50) },
  },
  // The demo's poster is wider than the frame; the still has the `/images` pane, down to its first
  // card's picture. pi's is the reply with its two linked pictures: the reply and the first of them.
  "image-preview": {
    claude: { still: "images.png", rect: R(686, 30, 540) },
    pi: { rect: R(2, 62, 634) },
  },
  // The demo's poster is the reader over the whole terminal; the still has the list in its pane, the
  // rows down to the third folder. pi's is the sidebar on a note, from its own left rule.
  notes: {
    claude: { still: "list.png", rect: R(686, 36, 540, 238) },
    pi: { rect: R(666, 12, 560, 256) },
  },
  // Below the cross that closes the pane. pi's menu is a sheet, as wide as its review and its draft below.
  open: {
    claude: { still: "git.png", rect: R(726, 36, 500, 136) },
    pi: { rect: R(254, 470, 724, 160) },
  },
  // pi's draft is a sheet in the middle of the screen: its title, its fields and the first lines.
  "linear-issue": {
    claude: { rect: R(731, 32, 500, 257) },
    pi: { rect: R(254, 57, 724, 315) },
  },
  // The demo's poster is the tool call alone; the still has the dialog on its review tab.
  questions: { pi: { still: "review.png", rect: R(2, 442, 594, 246) } },
  // pi's review stands on the prompt: the sheet with its rows, without the draft, which starts further left.
  spellfix: { claude: { rect: R(2, 476, 634, 270) }, pi: { rect: R(254, 370, 724, 258) } },
  "transcript-tweaks": { pi: { rect: R(2, 267, 594, 273) } },
  // The tool's result and the message that tells the moved session where it is now. Claude's has
  // no demo, so its still is the picture: the ask, the worktree `wt` made and the reply.
  worktree: { claude: { rect: R(8, 120, 594, 230) }, pi: { rect: R(2, 79, 594, 274) } },
};

export interface Look {
  h: Harness;
  /** The choices of the harness switch it shows under, for `data-h`. */
  under: string;
  /** Its name among the tiles, which src/pages/tiles/[tile].webp.ts cuts. */
  tile: string;
  src: string;
  /** The picture it is cut from, and the part that is shown. */
  file: string;
  rect: Rect;
  /** No crop was written for it, or one that is not in the picture any more. */
  uncut: boolean;
}

const repo = fileURLToPath(new URL("../../", root));

/** The picture of a plugin in a harness: the still its crop names, the poster of its demo, or its first still. */
function pictureOf(p: Plugin, h: Harness) {
  const { videos = [], stills = [] } = p.media ?? {};
  const named = `plugins/${p.name}/media/${CROPS[p.name]?.[h]?.still}`;
  return [
    ...stills.filter((s) => s.png === named),
    ...videos.filter((v) => v.harness === h).map((v) => ({ ...v, png: v.poster })),
    ...stills.filter((s) => s.harness === h && s.surface === "terminal"),
  ].find((s) => existsSync(join(repo, s.png)));
}

/** A plugin's pictures, one for each harness that has any: the one it is known by first (`posterOf`). */
export function looksOf(p: Plugin): Look[] {
  const looks = harnesses(p).flatMap((h) => {
    const picture = pictureOf(p, h);
    if (!picture) return [];
    const { png, width, height } = picture;
    const crop = CROPS[p.name]?.[h];
    const fits =
      crop &&
      (!crop.still || png.endsWith(`/${crop.still}`)) &&
      crop.rect.x + crop.rect.w <= width &&
      crop.rect.y + crop.rect.h <= height;
    const rect = fits ? crop.rect : R(0, 0, Math.min(FRAME.w, width), Math.min(FRAME.h, height));
    const tile = `${p.name}-${h}`;
    return [
      { h, tile, src: href(`tiles/${tile}.webp`), file: join(repo, png), rect, uncut: !fits },
    ];
  });
  const first =
    p.media?.videos[0]?.harness ?? p.media?.stills.find((s) => s.surface === "terminal")?.harness;
  looks.sort((a, b) => Number(b.h === first) - Number(a.h === first));
  // The first one also stands in for a harness without a picture.
  return looks.map((look, i) => ({
    ...look,
    under: ["both", "claude", "pi"]
      .filter((c) => c === look.h || (i === 0 && !looks.some((l) => l.h === c)))
      .join(" "),
  }));
}
