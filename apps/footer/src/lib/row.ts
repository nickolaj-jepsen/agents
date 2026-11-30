/**
 * The row this mod draws where Claude puts its hint under the prompt: pi's footer, part for part,
 * over the data a Claude mod is actually given.
 *
 * What pi's footer has, and what this row draws from the same shared code:
 *
 * | pi | here | from |
 * | --- | --- | --- |
 * | provider | absent | Claude gives a mod no provider name |
 * | model (bold, dim) | the same | `$.session.model()`, and `turn.step`'s `e.model` |
 * | effort chip (`⚡ medium`) | the same | `turn.step`'s `e.effort`; no other API reports it |
 * | extension statuses | absent | a mod cannot read another's status line |
 * | cache alarm | absent | no cache reading is exposed |
 * | context (`42% / 200k`) | the same | `$.session.usage().context` |
 * | cost | the same, once something is spent | `$.session.usage().cost`, an estimate |
 * | speed | absent | no reading is exposed |
 * | path, dimmed to its last segment | the same | `$.session.cwd()` and `$HOME` |
 * | branch, its glyph and dirty mark | the same | `git status --porcelain=v2 --branch` |
 * | pull-request glyph | absent | no PR reading is exposed to a mod |
 *
 * Nothing is filled in for a gap: a reading the host did not report is left out, never drawn as a
 * zero. The words, the colours and the order in which a narrow row gives them away are the shared
 * ones (`@agents/status`), so a Claude row and pi's footer say the same thing at the same width.
 *
 * The controls are pi's too, each on the part pi puts it on, and each one the canonical command
 * rather than a copy of a menu: the model on the model picker, the effort on the effort picker, the
 * checkout on `/open`, the branch on `/git`.
 */
import {
  layoutFooter,
  type FooterInput,
  type FooterLayout,
  type Part,
} from "@agents/status/footer.ts";
import { folderName, formatCost, sanitizeLabel, splitPath } from "@agents/status/format.ts";
import { branchPart, parseStatus } from "@agents/status/git.ts";
import { modelAlias } from "@agents/status/model-names.ts";
import { contextPart, effortPart } from "@agents/status/readings.ts";

/**
 * The address of each control. The layout carries a part's `id` as the hit (`hit: part.action ?
 * part.id : …`), so these are the parts' own ids — which is also what pi's footer presses by.
 */
export const HIT_MODEL = "model";
export const HIT_EFFORT = "effort";
export const HIT_OPEN = "path";
export const HIT_GIT = "branch";

/** What the row says, as the host reported it: nothing here is derived beyond the shared words. */
export type HostSnapshot = {
  /** The model the loop names: `$.session.model()`, or the model a `turn.step` resolved. */
  model: string;
  /** The level the last request asked for, when the model takes one (`turn.step`'s `effort`). */
  effort?: string;
  /** The folder the session runs in. */
  cwd: string;
  /** The person's home, which decides how the road to the checkout is shortened. */
  home: string;
  /** `git status --porcelain=v2 --branch` in `cwd`, or undefined where git did not answer. */
  gitOutput?: string;
  /** The live context window's share, from `$.session.usage()`: absent until a reply lands. */
  context?: { percent?: number; window?: number };
  /** What the session has cost, from `$.session.usage().cost`: an estimate, not a bill. */
  costUsd?: number;
};

/**
 * The parts, in pi's order: what is answering on the left, then the readings, the checkout and its
 * branch on the right. The model keeps pi's own emphasis — bold, in the neutral role — and the
 * effort chip wears the neutral one too, since Claude has no colour of its own for a level.
 */
export function footerParts(host: HostSnapshot): FooterInput {
  const folder = host.cwd ? splitPath(host.cwd, host.home) : undefined;
  const git = host.gitOutput === undefined ? null : parseStatus(host.gitOutput);
  const name = sanitizeLabel(host.model);
  const effort = effortPart(host.effort, { role: "dim", action: HIT_EFFORT });
  const context = contextPart(host.context?.percent, host.context?.window ?? 0);
  const path: Part | undefined = folder
    ? {
        id: "path",
        text: folder.parent + folder.name,
        // The last segment names the worktree or checkout: the part that reads, and the one a
        // narrow row keeps.
        short: folder.name,
        role: "text",
        spans: [
          { text: folder.parent, role: "dim" },
          { text: folder.name, role: "text" },
        ],
        action: HIT_OPEN,
      }
    : undefined;

  return {
    model: {
      id: "model",
      text: name || "no model",
      // The squeezed form is sized to the row, so it is measured in cells.
      ...(name ? { short: sanitizeLabel(modelAlias({ id: host.model })) } : {}),
      role: "dim",
      bold: true,
      action: HIT_MODEL,
    },
    ...(effort ? { effort } : {}),
    // The share of the model's window, beside the meters: absent, not zero, until a reply landed.
    ...(context ? { readings: [context] } : {}),
    // What was actually spent: a session on a plan spends no dollars, so nothing is drawn for it.
    ...(host.costUsd !== undefined && host.costUsd > 0
      ? { cost: { id: "cost", text: formatCost(host.costUsd) } }
      : {}),
    ...(path ? { path } : {}),
    // The folder's real name, not the cleaned one a row shows: a branch spelled like the folder it
    // is checked out in is the folder's word, whatever the row had to leave out of it.
    git: (mode) => {
      const part = host.cwd ? branchPart(git, null, mode, folderName(host.cwd)) : null;
      return part ? { ...part, action: HIT_GIT } : null;
    },
  };
}

/** The row at `width` cells: its spans, and the cells each control sits on. */
export const footerRow = (host: HostSnapshot, width: number): FooterLayout =>
  layoutFooter(Math.max(1, width), footerParts(host), undefined, 0);
