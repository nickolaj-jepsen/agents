// The mod's state contract. Claude Code wants it self-contained: the build writes the types this
// file imports from the lib into `dist/types.d.ts` ahead of it (tools/build/contract.ts).
import type { Duplicate, Form, Option } from "../lib/draft.ts";
import type { View } from "../lib/screen.ts";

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
