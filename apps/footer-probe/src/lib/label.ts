/**
 * The words of the hint row: the model and the checkout, laid out by the shared status layout
 * (`@agents/status`) so the line reads like the status line whose place it takes, and gives its
 * words away in the same order when the row is narrow.
 *
 * The whole row is one control: every span carries `OPEN_HIT`, the name a press on it carries.
 */
import type { Span } from "@agents/kit-core/lines.ts";
import { spansWidth } from "@agents/kit-core/lines.ts";
import { layoutFooter, type FooterInput } from "@agents/status/footer.ts";
import { folderName, sanitizeLabel } from "@agents/status/format.ts";
import { branchPart, parseStatus } from "@agents/status/git.ts";
import { modelAlias } from "@agents/status/model-names.ts";

/** The address of the label's control: what a press on it carries. */
export const OPEN_HIT = "footer-probe-open";

/** What the control says it does, after its words, dim: the row has no key, so the word is the hint. */
const ACTION = "Open";

/** A width no row reaches, so the layout hands back its parts at their own length. */
const NATURAL = 500;

/**
 * The width the layout's parts take at their own length: the row it is given, less the run of
 * spaces it puts between its two zones to fill it.
 */
const naturalWidth = (parts: FooterInput): number => {
  const spans = layoutFooter(NATURAL, parts, undefined, 0).spans;
  const fill = spans.reduce(
    (most, s) => (s.text.trim() === "" ? Math.max(most, s.text.length) : most),
    0,
  );
  return Math.max(1, spansWidth(spans) - fill);
};

export type LabelInput = {
  /** The session's model id, as `$.session.model()` gives it. */
  model: string;
  /** The folder the session runs in. */
  cwd: string;
  /** `git status --porcelain=v2 --branch`, or undefined where the folder is no repository. */
  gitOutput?: string;
  /** Cells the label may take, the action word included. */
  columns: number;
};

/**
 * The status line's words for the hint row, as spans: the model, the checkout and its branch at
 * their own length, and the action after them. A row too narrow for all of it takes the layout's
 * own ladder, which gives its words away in the order the status line does.
 */
export function labelSpans(input: LabelInput): Span[] {
  const git = input.gitOutput === undefined ? null : parseStatus(input.gitOutput);
  const name = sanitizeLabel(folderName(input.cwd));
  const parts: FooterInput = {
    model: { id: "model", text: modelAlias({ id: input.model }), role: "text" },
    path: { id: "path", text: name, short: name, role: "text" },
    git: (mode) => {
      const part = branchPart(git, null, mode, name);
      return part ? { ...part, action: OPEN_HIT } : null;
    },
  };
  // The layout fills the width it is given, so its own length is read from an unbound one and the
  // row is laid out again in what is left when that does not fit.
  // Two cells more than the parts take, which the layout spends on the gap between its zones.
  const room = Math.max(1, input.columns - ACTION.length - 1);
  const width = Math.min(room, naturalWidth(parts) + 2);
  const fitted = layoutFooter(width, parts, undefined, 0).spans;
  const label = [
    ...fitted,
    { text: " ", role: "dim" as const },
    { text: ACTION, role: "dim" as const },
  ];
  return label.map((s) => ({ ...s, hit: OPEN_HIT }));
}
