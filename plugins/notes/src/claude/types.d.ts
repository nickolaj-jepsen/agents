// The mod's state contract. Claude Code wants it self-contained: the build writes the types this
// file imports from the lib into `dist/types.d.ts` ahead of it (tools/build/contract.ts).
import type { Group, Note } from "../../../../packages/runtime/notes/src/shelf.ts";
import type { FooterNotice } from "../../../../packages/runtime/status/src/notice.ts";

/** What the folder the session runs in has: a store, no repository, or a store that failed. */
export type Place = "store" | "outside" | "none";

/** The store's groups as the list last loaded them, and what the link has to say. */
export type Shelf = { groups: Group[]; place: Place; notice: string | null };

export type Body = { text: string } | { problem: string };

/** The reader: the note it is on, how far it is scrolled, and its text once read. */
export type Reader = { id: string; offset: number; body?: Body };

/** Where the screen stands (`lib/screen.ts`'s state, less what `Shelf` holds). */
export type View = {
  focus: string | null;
  /** The list window's first line. */
  top: number;
  reader: Reader | null;
  /** What the last action has to say. */
  said: string | null;
};

/** What the band above the prompt says, the note its way in opens, and how many were written. */
export type Band = { text: string; newest: string; count: number };

declare module "claude-code" {
  interface PluginState {
    notes: {
      shelf: Shaped<Shelf>;
      view: Shaped<View>;
      /** Notes written since the person last looked; none while there are none. */
      band: Shaped<Band | null>;
      /** The band in short for the footer plugin's row, or null while there is no band. */
      footer: FooterNotice | null;
      /** The band's control the keyboard is on, once the band has it. */
      bandFocus: string | null;
      /** Whether a long group shows every note, not the first few (graphical surfaces). */
      showAll: boolean;
      /**
       * Whether the pane holds the keyboard, as far as the mod can tell: the engine says when the
       * ring moves in it and when the person types in the prompt, not when Escape leaves it.
       */
      keys: Shaped<boolean>;
    };
  }
}
