// The mod's state contract. Claude Code wants it self-contained, so it restates the shapes
// `lib/forms.ts` owns (`Action`, `Entry`, `ItemView` as `Item`, `View`, `Answer`, `Form` and
// `Draft` inside `Held`); the module assigns the lib's values to these, so `tsc` flags a drift.

export type Action =
  | { do: "pick" | "choose"; entry: number }
  | { do: "write" | "note"; text: string }
  | { do: "go"; step: number }
  | { do: "move"; by: number }
  | {
      do: "accept" | "next" | "back" | "forward" | "skip" | "clear" | "review" | "flip";
    };

export type Entry = {
  kind: "option" | "accept" | "write";
  /** The option's letter as the message printed it ("B"); "" for any other entry, and in a pick list. */
  key: string;
  /** The key that picks it: `key`, else one its `Lettering` gave it; "" with none left. */
  letter: string;
  text: string;
  /** The lines that continued it, drawn under it. */
  detail: string;
  isRecommended: boolean;
  isChosen: boolean;
};

export type Item = {
  /** As printed ("Q3", "2"). */
  label: string;
  title: string;
  /** Markdown: what the item said besides its title, options and recommendation. */
  body: string;
  entries: Entry[];
  /** The entry the cursor starts on. */
  start: number;
  /** What it recommends among its options and why, "" with none. */
  recommended: string;
  /** Whether several of its options make one answer: a pick adds one or takes it out. */
  isSeveral: boolean;
  /** Whether there is a recommendation to take. */
  canAccept: boolean;
  /** The recommended option keys, e.g. "B" or "B, C"; empty for prose recommendations. */
  accepts: string;
  note: string;
  /** The write-in answer, "" for none. */
  written: string;
};

/** All there is to draw of the draft (`view` in the core). */
export type View = {
  id: string;
  kind: "round" | "picks";
  title: string;
  count: number;
  answered: number;
  /** The item shown, or `count` for the review. */
  step: number;
  isReview: boolean;
  item: Item | null;
  review: {
    label: string;
    title: string;
    shown: string;
    isAnswered: boolean;
    note: string;
  }[];
  /** Said last, about the whole round. */
  note: string;
  reply: string;
};

export type Answer =
  | { kind: "option"; index: number }
  | { kind: "options"; indices: number[] }
  | { kind: "accept" }
  | { kind: "text"; text: string };

/** The form and the answers so far, as the core parses and steps them. */
export type Held = {
  form: {
    kind: "round" | "picks";
    items: {
      /** As printed ("Q3", "2"). */
      label: string;
      /** The message printed no label for this lone question, so the reply is only the answer. */
      unlabelled?: boolean;
      title: string;
      /** Markdown: what the item said besides its title, options and recommendation. */
      body: string;
      options: { key: string; text: string; detail: string }[];
      recommended?: string;
      recommendedOption?: number;
      recommendedOptions?: number[];
    }[];
  };
  draft: {
    answers: (Answer | null)[];
    notes: string[];
    note: string;
    step: number;
    /** The item a move or a flip left for the review, where a flip goes back to; absent, the first. */
    from?: number;
  };
};

/** The field being typed in: the shown item's write-in, or a note. */
export type Editing = "write" | "note" | null;

export type TranscriptRound = {
  source: string;
  preamble: string;
  /** What the message says after its last question, which no card draws; drawn before the closing row. */
  epilogue?: string;
  matchByText?: boolean;
  /** One anchor per question plus review, or one shared message anchor. */
  anchors: string[];
  /** A transcript anchor per review question, then one for the footer. */
  frozen?: Held;
  sent?: true;
};

/**
 * What a round's message draws from, kept with the round to answer so that a resume can draw
 * its cards again: the entry less where the cards were seated, which does not come back.
 */
export type KeptRound = Omit<TranscriptRound, "anchors" | "frozen" | "sent">;

export type RoundEditor = {
  from: number;
  surface: "terminal" | "desktop" | "vscode" | "mobile";
  /** Number of fields in a single-line inline editor, if extended. */
  lines?: number;
};

/** The last turn's form, while it can still be answered. */
export type Current = {
  /** The session's own, kept nowhere else. */
  held: Held;
  /** What `held` draws as. */
  view: View;
  editing: Editing;
  /**
   * Whether the band holds the keyboard on a terminal: true only after a `ui.focus` that moved
   * the ring into it. A click in the transcript gives the keys back to the prompt and the band
   * is not told, so the actions that take them say so themselves.
   */
  hasKeys?: boolean;
  /**
   * A field shown above the prompt that has not received keyboard focus yet.
   */
  pending?: { from: number; field: NonNullable<Editing>; isWarned?: true };
  /** Drawn as the form, not its one row. */
  isOpen: boolean;
  /** The reply the last fill put in the prompt, so the next one takes its place. */
  filled: string | null;
  /** The answers placed in the prompt, which may differ from the latest picks. */
  filledRound?: Held;
  /** The message the round is in, by id, where it is drawn in the transcript. */
  transcript?: string;
  /** That message's entry, which a resume puts back (`transcript` is not kept). */
  round?: KeptRound;
  writer?: RoundEditor;
};

/** A round a send set aside, with the message it is drawn in. */
export type AsideRound = Held & { transcript?: string; round?: KeptRound };

declare module "claude-code" {
  interface PluginState {
    answer: {
      current: Shaped<Current | null>;
      /** The round a send set aside, which `/answer` brings back. */
      aside: Shaped<AsideRound | null>;
      transcript: Shaped<Record<string, TranscriptRound>>;
    };
  }
}
