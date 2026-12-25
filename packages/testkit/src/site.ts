/**
 * What a package records for the site: a `site.scenarios.ts` in its e2e folder default-exports
 * `site({...})`, its demo tour, stills and VS Code pictures, and the steps that pace a tour.
 */
import type { HarnessName } from "./harness.ts";
import type { Scenario, Step } from "./scenario.ts";
import type { VscodeStep } from "./vscode.ts";

export type SiteScenario = Scenario & {
  /** One sentence under the picture. */
  caption: string;
  /** Capture embedded Kitty images on a private display instead of using the tui-test rasterizer. */
  capture?: "kitty";
  /** The folder the agent runs in, as its header shows it (`/tmp/s-x7k2/<project>`). Default `app`. */
  project?: string;
  /** The agent it runs in. Default claude. */
  harness?: HarnessName;
};

export type SiteDemo = SiteScenario & {
  /**
   * Played before the recording starts, up to where the plugin shows. The site plays a demo as soon
   * as it is on screen, in place of its poster, so a tour that opens on an empty prompt hides the
   * plugin from a visitor for as long as the typing takes.
   */
  prepare: Scenario["steps"];
  /**
   * What the recording may weigh, in bytes, when the tour is worth more than `BUDGET.mp4`. Shorten
   * a tour before giving it one.
   */
  budget?: number;
};

/** A picture of the mod in VS Code's Claude Code extension: the panel at `VSCODE_SIZE`. */
export type SiteVscode = {
  /** One sentence under the picture. */
  caption: string;
  /** The scenario of `plugins/<plugin>/src/e2e/vscode.scenarios.ts` that reaches the screen. */
  scenario: string;
  /** Played after the scenario's own steps, for a screen it stops short of. */
  steps?: VscodeStep[];
};

export type SiteSet = {
  plugin: string;
  /**
   * The tour, recorded: its `steps` are the video, its last screen the poster. A plugin with both
   * halves gives one per harness, the first shown first; at most one per harness.
   */
  demo?: SiteDemo | SiteDemo[];
  /** Named screens in display order. */
  stills: Record<string, SiteScenario>;
  /** Named pictures of the Claude panel in VS Code, in display order, as `vscode-<name>.png`. */
  vscode?: Record<string, SiteVscode>;
};

/** Identity, for the types. */
export const site = (set: SiteSet) => set;

/** A small seeded generator (mulberry32), so a recording's rhythm is the same on every run. */
function rng(seed: string) {
  let a = 0x9e3779b9;
  for (const ch of seed) a = Math.imul(a ^ ch.charCodeAt(0), 0x85ebca6b) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Types `text` a key at a time, as a person does, for a video: `ms` is the average gap between
 * keys. The gaps vary, run longer after a space or punctuation and now and then hesitate, and
 * each key is scheduled against the start, so the time a key takes to send does not stretch the
 * next gap. A short beat at the end is the glance before Enter.
 */
export const slow = (text: string, ms = 70, beat = 350): Step => ({
  run: async (s) => {
    const rand = rng(text);
    const t0 = Date.now();
    let due = 0;
    for (const ch of text) {
      const wait = t0 + due - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      await s.term.type(ch);
      let gap = ms * (0.55 + rand() * 0.9);
      if (ch === " ") gap *= 1.25;
      else if (/[.,/`:;?!]/.test(ch)) gap *= 1.6;
      if (rand() < 0.04) gap += 150 + rand() * 250;
      due += gap;
    }
    await new Promise((r) => setTimeout(r, beat * (0.8 + rand() * 0.4)));
  },
});

/** The most a pause is cut to, ms. */
const PAUSE_MAX = 2600;

/**
 * A demo's steps as a person would pace them. A `sleep` is the author's rough dwell, and every
 * key or click already waits for the screen to settle on top of it, so it is cut to 70% and
 * varied by a fifth either way, so a run of equal sleeps does not tick like a metronome; none
 * runs past `PAUSE_MAX`, the last one (the hold on the result) a little longer. Other steps pass.
 */
export function pace(steps: Step[], seed: string): Step[] {
  const rand = rng(seed);
  const last = steps.map((s) => "sleep" in s).lastIndexOf(true);
  return steps.map((step, i) => {
    if (!("sleep" in step)) return step;
    const cap = i === last ? PAUSE_MAX * 1.2 : PAUSE_MAX;
    const ms = Math.min(cap, step.sleep * 0.7 * (0.8 + rand() * 0.4));
    return { sleep: Math.round(Math.max(150, ms)) };
  });
}

/** In a demo: the poster is the screen at this step, not the last one. */
export const poster: Step = {
  run: async (s) => {
    if (s.poster) await s.png(s.poster.path, s.poster.opts);
  },
};

/** A key `n` times, `ms` apart: a field that redraws on every key drops keys sent faster. */
export const slowPress = (key: string, n: number, ms = 70): Step => ({
  run: async (s) => {
    for (let i = 0; i < n; i++) {
      await s.term.press(key);
      await new Promise((r) => setTimeout(r, ms));
    }
  },
});
