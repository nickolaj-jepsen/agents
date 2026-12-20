// The mod's state contract. Claude Code wants it self-contained: the build writes the types this
// file imports from the lib into `dist/types.d.ts` ahead of it (tools/build/contract.ts).
import type { Action, Menu, MenuKind, Row } from "../lib/menus.ts";

declare module "claude-code" {
  interface PluginState {
    open: {
      menu: Menu | null;
      showAll: boolean;
      /** The row the terminal's keyboard is on. */
      focus: string | null;
      /** The terminal list's first line. */
      top: number;
      /** Whether the pane has the keyboard. */
      held: boolean;
    };
  }
}
