/**
 * The home page's pictures: a plugin's poster, cropped to the part that shows the plugin (its pane,
 * form, menu or draft) and shown at 1:1, so the terminal text stays readable in a tile. A plugin or
 * harness with no entry shows the top left of its poster, as much as the plate holds, and
 * `uncropped` names it so the build can say a crop is missing.
 */
import { mediaUrl, postersOf, type Harness, type Plugin } from "./content.ts";

interface Crop {
  /** A still in the plugin's media folder to use instead of the video's poster. */
  still?: string;
  /** The part to show, in the source image's pixels. */
  rect: { x: number; y: number; w: number; h: number };
}

/** Crop coordinates are in source pixels. Check the home page crops after rerecording a demo. */
const R = (x: number, y: number, w = 620, h = 260): Crop["rect"] => ({ x, y, w, h });
const CROPS: Record<string, Partial<Record<Harness, Crop>>> = {
  // The review: the answers so far above the prompt, and the form that fills it.
  answer: { claude: { rect: R(0, 372) }, pi: { rect: R(8, 384) } },
  // The task's result as `bg_wait` returns it, and the top of the completion message under it.
  bg: { pi: { rect: R(16, 112, 620, 270) } },
  // The peer's message with its reply address, and `list_agents` under it.
  "claude-peers": { pi: { rect: R(16, 150, 620, 250) } },
  // The first message and `/program-resume` below it: the command and directory the terminal holds.
  "program-resume": { claude: { rect: R(16, 136, 840, 224) } },
  // The border is as wide as the terminal, so the still from a narrow one holds it whole: the name,
  // the chips and the share of the window, under the reply that filled it.
  "prompt-frame": { pi: { still: "narrow.png", rect: R(16, 146, 640, 264) } },
  // The poster is pi's empty startup screen; the still has the stashed-draft line beside the editor.
  // A short crop, centred in the plate, so it is the stash and the editor and not black.
  "claude-commands": { pi: { still: "stashed.png", rect: R(0, 586, 640, 120) } },
  // Panes start at their own left rule (x 680), so no neighbouring pane shows; pi's sidebar starts
  // at its own (x 660), with nothing but the empty transcript to its left. Claude's ends under
  // the card the keyboard is on, which is two rows and would be cut through at the default height.
  docfix: {
    claude: { rect: R(686, 30, 546, 286) },
    pi: { still: "pi.png", rect: R(664, 16, 560, 250) },
  },
  // pi's session picker, with the name as its only row, over the footer that shows it too.
  "auto-name": { pi: { rect: R(6, 500, 620, 240) } },
  exa: { pi: { rect: R(16, 84, 620, 280) } },
  // The line is as wide as the terminal too: the narrow stills hold it whole, under a reply.
  footer: {
    claude: { still: "narrow.png", rect: R(16, 128, 640, 280) },
    pi: { still: "pi-narrow.png", rect: R(16, 4, 640, 280) },
  },
  // Herdr's window from its top left: the sidebar, and the popup over it.
  "herdr-bridge": {
    claude: { rect: R(0, 50, 660, 410) },
    pi: { rect: R(0, 50, 480, 270) },
  },
  // The demo's poster is wider than the plate; the still has the `/images` pane, down to its first
  // card's picture. pi's is the reply with its two linked pictures: the reply and the first of them.
  "image-preview": {
    claude: { still: "images.png", rect: R(686, 30, 546, 294) },
    pi: { rect: R(16, 64, 620, 262) },
  },
  // The demo's poster is the reader over the whole terminal; the still has the list in its pane, the
  // rows down to the third folder. pi's is the sidebar on a note, from its own left rule.
  notes: {
    claude: { still: "list.png", rect: R(692, 36, 528, 236) },
    pi: { rect: R(668, 16, 560, 250) },
  },
  open: {
    claude: { still: "git.png", rect: R(724, 16, 508, 190) },
    pi: { rect: R(256, 464, 720, 160) },
  },
  // pi's draft is a sheet in the middle of the screen: its title, its fields and the first lines.
  "linear-issue": { claude: { rect: R(724, 30, 508) }, pi: { rect: R(270, 56, 660, 290) } },
  // The demo's poster is the tool call alone; the still has the dialog on its review tab.
  questions: { pi: { still: "review.png", rect: R(8, 450, 620, 232) } },
  // pi's review stands on the prompt: the sheet with its rows, and the draft under it.
  spellfix: { claude: { rect: R(0, 470, 640) }, pi: { rect: R(266, 370, 700, 300) } },
  "transcript-tweaks": { pi: { rect: R(16, 283, 620, 244) } },
  // The tool's result and the message that tells the moved session where it is now. Claude's has
  // no demo, so its still is the picture: the ask, the worktree `wt` made and the reply.
  worktree: { claude: { rect: R(16, 136, 620, 212) }, pi: { rect: R(16, 100, 620, 290) } },
};

export interface Look {
  h: Harness;
  src: string;
  /** The source image's size. */
  width: number;
  height: number;
  /** The shown part, if cropped. */
  rect?: Crop["rect"];
}

export function looksOf(p: Plugin): Look[] {
  return postersOf(p).map((look) => {
    const c = CROPS[p.name]?.[look.h];
    if (!c) return look;
    if (!c.still) return { ...look, rect: c.rect };
    // A still is measured by itself: one from a narrow terminal is smaller than the poster.
    const png = `plugins/${p.name}/media/${c.still}`;
    const still = p.media?.stills.find((s) => s.png === png);
    return {
      ...look,
      src: mediaUrl(png),
      width: still?.width ?? look.width,
      height: still?.height ?? look.height,
      rect: c.rect,
    };
  });
}

/** The pictures no crop was written for, as `name (harness)`: the home page says so when it builds. */
export function uncropped(plugins: Plugin[]): string[] {
  return plugins.flatMap((p) =>
    looksOf(p)
      .filter((look) => !look.rect)
      .map((look) => `${p.name} (${look.h})`),
  );
}
