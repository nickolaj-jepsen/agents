/**
 * The one part of Claude Code's mods API that is newer than the pinned 2.1.330: the
 * `BesidePrompt` cell.
 *
 * A cell beside the prompt, and what floats from it, arrived in 2.1.331 — after the API types
 * this repo checks against (the `.claude-types` snapshot beside each app, written by the engine
 * the flake pins). The site is declared here — the event a cell is given, and the elements it is painted with — so every
 * other file keeps the pinned types. `claude.tsx` registers it with the engine's own `on`, spelled
 * as its validator demands, casting the site's name alone. On 2.1.330 the hook is registered and
 * never raised, which is why the checkout's menu takes the pane there: no cell ever reports a room
 * (`popover.ts`).
 */
import type { EngineInterface, RenderComponent } from "claude-code";

/**
 * What a `BesidePrompt` drawing is given, as 2.1.331 and later declare it.
 *
 * A cell stands on the foot of the row under the prompt and takes the width it measures; a Box
 * drawn `position: "absolute"` floats instead, above the prompt and in from the terminal's right
 * edge. The terminal raises the site in its fullscreen layout alone, and not while a picker, the
 * help or a collapsed band is on screen.
 */
export type BesideEvent = {
  surface: "terminal";
  /** The terminal's layout, as every drawing has it: a footer press floats only in fullscreen. */
  viewport?: { isFullscreen?: boolean };
  props: {
    /**
     * Columns a floating Box may reach, in from the right edge of the terminal. The popover's
     * width comes from it, and the pane opens instead when it is too narrow for one.
     */
    floatColumns: number;
    /**
     * Rows a floating Box may reach above the top of what is stacked on the prompt. What the
     * popover may be tall comes from it: taller, it would lose its top edge and title.
     */
    floatRows: number;
    /** Columns all the cells may take together, one blank between each two; 0 with none spare. */
    maxColumns: number;
  };
};

/**
 * The elements a cell is painted with. `$.ui.resolve` reads the engine's table for a surface and a
 * component, and only the component's name is cast: the terminal's table is the pinned one.
 */
export const resolveBeside = ($: EngineInterface) =>
  $.ui.resolve({ surface: "terminal", component: "BesidePrompt" as RenderComponent });
