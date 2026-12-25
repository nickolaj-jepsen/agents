// The types src/claude/types.d.ts imports, and what they reach: written by the build from the plugin's own files.
/**
 * Drafting a Linear issue and filing it: what both clients do behind the draft they show.
 * A client gives it a `Host` (how to call Linear, ask a model, and keep the draft) and draws
 * the `Form` it fills. No imports, no Node or DOM APIs.
 */
/** One choice of a field: what Linear is sent, and what the person reads. */
export type Option = {
  value: string;
  label: string;
};
/** An open issue that already covers the seed, and the comment proposed for it. */
export type Duplicate = {
  issue: string;
  title: string;
  comment: string;
  /** How that issue's own description starts, to tell whether it is the same thing. */
  about?: string;
  /** Its team's key and how far along it is, in Linear's words for a status's kind. */
  team?: string;
  status?: string;
};
/** What a draft is written from: something flagged for the person, or their own note. */
export type Seed = {
  kind: "insight" | "note";
  text: string;
};
export type Form = {
  /** Tells a late duplicate check whether its draft is still the one open. */
  draftId: string;
  phase: "drafting" | "ready" | "filing" | "failed";
  /** While drafting, what is being waited for: Linear's teams, then the model's draft. */
  stage: "linear" | "writing";
  error: string | null;
  seed: Seed;
  /** Appended to the description when filed: repository, branch and session. */
  source: string;
  teams: Option[];
  statuses: Option[];
  labels: Option[];
  projects: Option[];
  team: string;
  title: string;
  /** Bumped when a text field of the draft is submitted, for a client that has to remount it. */
  fieldRevision: number;
  description: string;
  priority: number;
  state: string;
  labelIds: string[];
  project: string;
  duplicate: Duplicate | null;
  isCheckingDuplicates: boolean;
  /**
   * When what Enter does last changed under the person: the draft arrived, or a duplicate was
   * found. A client ignores an Enter that comes right after, as one meant for what was there.
   */
  settledAt: number;
};
export type FieldId = "team" | "status" | "priority" | "labels" | "project";
export type View = {
  /**
   * The draft, its title or its description being typed, one field's choices, or what to do
   * about a duplicate.
   */
  step: "review" | "title" | "body" | "duplicate" | {
    pick: FieldId;
  };
  /** Lines of the description scrolled past. */
  top: number;
  /** The keyboard's row among a field's choices, or the answer chosen for a duplicate. */
  focus: number;
  /** Discard was pressed: the buttons' row asks before the draft goes. */
  isConfirming: boolean;
  /** Open the issue in the browser once it is filed. */
  opens: boolean;
  /** When this step was come to: an Enter right after it was meant for the step before. */
  since: number;
};

// src/claude/types.d.ts, less its imports.
// The mod's state contract. Claude Code wants it self-contained: the build writes the types this
// file imports from the lib into `dist/types.d.ts` ahead of it (tools/build/contract.ts).

/** The text of the card a Linear issue was drafted from, hidden until another card replaces it. */
export type Hidden = string | null;

/** The graphical surfaces' editing of the draft: the property (or the title) opened in place. */
export type Editing = {
  // `title`, or a property: `team`, `status`, `priority`, `labels`, `project`.
  field: string | null;
  // What is typed in the field that finds a label to add, and its remount count to empty it.
  query: string;
  queryRevision: number;
  // The labels offered as on-or-off: the chosen ones when editing opened, and any added since.
  shown: string[];
};

/** What the last filed issue used, the fallback for the next draft. */
export type Last = { team: string; priority: number; open?: boolean };

/** An issue filed this session, echoed above the prompt until dismissed. */
export type Filed = { key: string; title: string; url: string };

declare module "claude-code" {
  interface PluginState {
    "linear-issue": {
      hidden: Hidden;
      form: Form | null;
      filed: Filed[];
      // Where the terminal's screen is: its step, its scroll and the keyboard's row.
      view: View;
      // Whether the pane holds the keyboard, as far as the engine says.
      keys: boolean;
      // Set by the chip's first Discard press; a second within a few seconds discards.
      isDiscardArmed: boolean;
      // Whether the possible duplicate is opened in place (graphical surfaces).
      isDuplicateOpen: boolean;
      // The property opened to be set, and the label search (graphical surfaces).
      editing: Editing;
    };
  }
}
