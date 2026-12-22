// The types src/claude/types.d.ts imports, and what they reach: written by the build from the plugin's own files.
export type NoteKind = "markdown" | "html";
export type Note = {
  /** The note's own address in the list: its group and its path below the store. */
  id: string;
  /** Its path below its group's folder. */
  name: string;
  /** Its whole path on disk. */
  file: string;
  kind: NoteKind;
  /** When it was last written. */
  at: number;
};
export type Group = {
  /** The folder's name; `MEMORY` or `ARTIFACTS` for what the harness saved. */
  label: string;
  /** Newest first. */
  notes: Note[];
  /** How many of the folder's files are no notes. */
  artefacts: number;
  /** The harness writes these, not the agent's skills: they are read, never moved. */
  isMemory?: boolean;
  /** Antigravity conversation artifacts: read-only, excluded from store badge counts. */
  isArtifact?: boolean;
};
/** The colour a notice wears, which is its band's. */
export type FooterNoticeRole = "dim" | "success" | "warning" | "error";
/** One notice: a few words, with no plugin's name before them. */
export type FooterNotice = {
  text: string;
  role: FooterNoticeRole;
};

// src/claude/types.d.ts, less its imports.
// The mod's state contract. Claude Code wants it self-contained: the build writes the types this
// file imports from the lib into `dist/types.d.ts` ahead of it (tools/build/contract.ts).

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
