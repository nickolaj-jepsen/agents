/**
 * The harness logos. Sprite.astro puts each on the page once and Glyph.astro refers to them, so a
 * harness without one here fails the build instead of leaving a gap. Claude Code's is the pixel
 * mascot (thesvg.org/icon/claude-code, mono), Antigravity's the arch (lobehub's icons, MIT), and pi's
 * the press kit's (pi.dev/press-kit), cropped to the mark. They keep their own colors: pi's are darker
 * in the light theme, where the press kit's have less than 3:1 on the page.
 */
import type { Harness } from "./harness.ts";

interface Logo {
  /** The logo's own shape, which the symbol is cropped to: x, y, width, height. */
  box: [number, number, number, number];
  body: string;
}

/** Glyph.astro sets `--glyph-ink` where the logos can't have colors of their own. */
const fill = (color: string) => `style="fill:var(--glyph-ink,${color})"`;
const LOGOS: Record<Harness, Logo> = {
  claude: {
    box: [0, 5, 24, 15],
    body: `<path ${fill("var(--fp-accent-ink)")} fill-rule="evenodd" clip-rule="evenodd" d="M20.998 10.949H24v3.102h-3v3.028h-1.487V20H18v-2.921h-1.487V20H15v-2.921H9V20H7.488v-2.921H6V20H4.487v-2.921H3V14.05H0V10.95h3V5h17.998v5.949zM6 10.949h1.488V8.102H6v2.847zm10.51 0H18V8.102h-1.49v2.847z"/>`,
  },
  pi: {
    box: [165.29, 165.29, 469.43, 469.43],
    body:
      `<path ${fill("light-dark(#AF3029,#F09082)")} d="M165.29 165.29H517.36V400H400V282.65H165.29Z"/>` +
      `<path ${fill("light-dark(#205EA6,#4D9ABF)")} d="M165.29 282.65H282.65V400H400V517.36H282.65V634.72H165.29Z"/>` +
      `<path ${fill("light-dark(#8A6803,#F1BE58)")} d="M517.36 400H634.72V634.72H517.36Z"/>`,
  },
  agy: {
    box: [0, 0, 24, 24],
    body: `<path ${fill("var(--fp-text-soft)")} fill-rule="evenodd" d="M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z"/>`,
  },
};

export const logos = Object.entries(LOGOS) as [Harness, Logo][];

/** The box an svg showing the logo has: the logo's size, so no whitespace is left around a wide one. */
export function logoBox(h: Harness): string {
  // Astro checks no types when it builds, so a harness added without a logo is caught here.
  const logo: Logo | undefined = LOGOS[h];
  if (!logo) throw new Error(`no logo for the harness ${h} (src/lib/glyphs.ts)`);
  return `0 0 ${logo.box[2]} ${logo.box[3]}`;
}
