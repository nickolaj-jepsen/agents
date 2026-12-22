// The mod's state contract. Claude Code wants it self-contained: the build writes the types this
// file imports from the lib into `dist/types.d.ts` ahead of it (tools/build/contract.ts).
import type { Action, Answer, Draft, Entry, Held, View } from "../lib/forms.ts";

/** The field being typed in: the shown item's write-in, a note, or a question back about the item. */
export type Editing = "write" | "note" | "ask" | null;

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
  /** On a terminal the prompt is the field: what the person had in it, to put back after. */
  draft?: { text: string; cursor: number };
  /** The cards had the keys when the prompt became the field, and get them back after. */
  hadKeys?: boolean;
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
   *
   * `"prompt"` after a field the cards' keys opened: the prompt has the keyboard, which no mod can
   * give back to the band, and the mod takes the cards' keys there until Escape or other typing.
   */
  hasKeys?: boolean | "prompt";
  /** Drawn as the form, not its one row. */
  isOpen: boolean;
  /** The reply the last fill put in the prompt, so the next one takes its place. */
  filled: string | null;
  /** The answers placed in the prompt, which may differ from the latest picks. */
  filledRound?: Held;
  /**
   * `filled` is answers typed in the prompt, which a key on the cards took there while they stayed
   * in the prompt: as long as they stand there, Enter sends what the cards say.
   */
  isTaken?: boolean;
  /** The message the round is in, by id, where it is drawn in the transcript. */
  transcript?: string;
  /** That message's entry, which a resume puts back (`transcript` is not kept). */
  round?: KeptRound;
  writer?: RoundEditor;
};

/**
 * What a sent round comes back from: its answers, and the id of the form its message asks. The
 * rest is read from the message again, so what is kept with the conversation stays small.
 */
export type SentRound = { form: string; draft: Draft };

/** A round a send set aside, with the message it is drawn in. */
export type AsideRound = Held & { transcript?: string; round?: KeptRound };

declare module "claude-code" {
  interface PluginState {
    answer: {
      current: Shaped<Current | null>;
      /** The round a send set aside, which `/answer` brings back. */
      aside: Shaped<AsideRound | null>;
      transcript: Shaped<Record<string, TranscriptRound>>;
      /** The rounds sent, by message, for a resume to draw their cards again. */
      sent: Shaped<Record<string, SentRound>>;
      /**
       * What the prompt holds while it is a card's field, or answers to the round: for the cards to
       * show. "" while it holds a message.
       */
      live: Shaped<string>;
    };
  }
}
