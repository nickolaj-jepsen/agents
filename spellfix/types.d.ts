// The types src/claude/types.d.ts imports, and what they reach: written by the build from the plugin's own files.
/** The colour a notice wears, which is its band's. */
export type FooterNoticeRole = "dim" | "success" | "warning" | "error";
/** One notice: a few words, with no plugin's name before them. */
export type FooterNotice = {
  text: string;
  role: FooterNoticeRole;
};
/**
 * Spellfix's logic that needs no engine: which words to check, the model's prompt and reply,
 * where its extras land, and the personal dictionary format. Plain ES with no Node or engine
 * API.
 */
export type Miss = {
  word: string;
  start: number;
  end: number;
};

// src/claude/types.d.ts, less its imports.
// The mod's state contract. Claude Code wants it self-contained: the build writes the types this
// file imports from the lib into `dist/types.d.ts` ahead of it (tools/build/contract.ts).

/** One decision in the batch review: the same replacement at one or more places in the draft. */
export type Finding = {
  word: string;
  fix: string | null;
  kind: "typo" | "casing" | "real word" | "unsure";
  offsets: Miss[];
  checked: boolean;
};

/** The open batch review's state, shared by terminal and graphical surfaces. */
export type ReviewState = {
  text: string;
  findings: Finding[];
  index: number;
  top: number;
  isChecking: boolean;
  isPendingAll: boolean;
  aiError?: string;
  /** Words Haiku called correct, staged to be written to the personal dictionary on Apply. */
  pendingAdd: string[];
  /** Explicit user toggle overrides keyed by `findingKey`. */
  overrides: Record<string, boolean>;
};

/** `original` is the draft and cursor Apply started from; `learned` are words added to the dictionary. */
export type Report = {
  original: { text: string; cursor: number };
  fixed: string;
  changes: string[];
  learned: string[];
};

declare module "claude-code" {
  interface PluginState {
    spellfix: {
      count: number;
      /** Count of default-checked fixes from the prefetched batch for the current draft, or null. */
      ready: Shaped<number | null>;
      hasDraft: boolean;
      review: Shaped<ReviewState | null>;
      report: Shaped<Report | null>;
      isBusy: boolean;
      /** The closed band's one line for the footer plugin's row; null under a review or a report. */
      footer: FooterNotice | null;
      focus: string | null;
    };
  }
}
