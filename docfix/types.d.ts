// The types src/claude/types.d.ts imports, and what they reach: written by the build from the plugin's own files.
export type Kind = "wrong" | "missing" | "stale";
export type Status = "open" | "dismissed";
export type Evidence = {
  at: string;
  session: string;
  text: string;
};
export type Suggestion = {
  id: string;
  /** Repo-relative path of the doc. */
  target: string;
  kind: Kind;
  claim: string;
  status: Status;
  created: string;
  updated: string;
  /** When it was dismissed, "" while open. */
  dismissed: string;
  /** Every session that filed it, oldest first; its length is the seen count. */
  sessions: string[];
  evidence: Evidence[];
};
/** What the person set a row to in /docfix; a row with none is skipped. */
export type Choice = "apply" | "dismiss";
/** The colour a notice wears, which is its band's. */
export type FooterNoticeRole = "dim" | "success" | "warning" | "error";
/** One notice: a few words, with no plugin's name before them. */
export type FooterNotice = {
  text: string;
  role: FooterNoticeRole;
};

// src/claude/types.d.ts, less its imports.
// The mod's state contract. Claude Code wants it self-contained: the build writes the types this
// file imports from the lib into `dist/types.d.ts` ahead of it (tools/build/contract.ts). The shapes
// written here are the mod's own.

/** What the line under the title says when something went wrong, and in which role. */
export type Said = { text: string; status: "success" | "warning" | "error" };

/** Where the terminal screen stands (`lib/screen.ts`'s state, less what other atoms hold). */
export type View = {
  /** The suggestion the keyboard is on. */
  focus: string | null;
  /** The reader's piece of evidence, while it is open. */
  reader: number | null;
  scroll: { list: number; detail: number };
  /** Close asks before it throws away what is set. */
  confirming: boolean;
  /** How many are dismissed already, for the screen with nothing open. */
  dismissed: number;
};

declare module "claude-code" {
  interface PluginState {
    docfix: {
      /** The open queue as the pane last loaded it. */
      queue: Shaped<Suggestion[]>;
      /** The open count for the footer plugin's row, or null; the band draws only while it is set. */
      footer: FooterNotice | null;
      /** The key of the pane element holding the focus ring. */
      focused: string | null;
      /** What each row is set to; a row not in it is skipped. Closing the pane carries it out. */
      choices: Shaped<Record<string, Choice>>;
      /** Ids whose evidence the list shows. */
      expanded: Shaped<string[]>;
      /** Whether a long queue shows every suggestion, not the first few (graphical surfaces). */
      showAll: boolean;
      /** One line under the title when something went wrong. */
      notice: Shaped<Said>;
      /** The terminal screen's focus, reader, scroll and close question. */
      view: Shaped<View>;
      /**
       * Whether the pane holds the keyboard, as far as the mod can tell: the engine says when the
       * ring moves in it and when the person types in the prompt, not when Escape leaves it.
       */
      keys: Shaped<boolean>;
    };
  }
}
