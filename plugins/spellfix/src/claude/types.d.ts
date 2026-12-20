// The mod's state contract. Claude Code wants it self-contained, so it restates the shapes
// `lib/spellfix.ts` and `lib/review.ts` own; the module assigns the shared values to these,
// so `tsc` flags a drift.

export type Miss = { word: string; start: number; end: number };

/** A typo Haiku found that hunspell didn't flag: a real word (`form` for `from`) or one hunspell skipped (`dense/consice`). */
export type Extra = Miss & { fix: string };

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
      focus: string | null;
    };
  }
}
