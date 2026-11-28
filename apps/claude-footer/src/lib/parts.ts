/**
 * Claude's native input as the footer's parts: the same words, colours and priority ladder pi's
 * footer draws, with the data Claude actually reports. Nothing is invented to fill a gap — a
 * harness that reports no provider, no second provider's status and no speed leaves those parts out
 * — and nothing here names a control, because a native status line is informational and reaches no
 * action.
 *
 * A label the host wrote (the model's display name, a branch, a folder) is somebody else's text:
 * every part that carries one is sanitised before it lands on the row.
 */
import { formatCost, sanitizeLabel, splitPath } from "@agents/status/format.ts";
import type { BranchMode, FooterInput, Part } from "@agents/status/footer.ts";
import { branchPart, type GitState, type PrKind, type PrRef } from "@agents/status/git.ts";
import { modelAlias } from "@agents/status/model-names.ts";
import { contextPart, effortPart } from "@agents/status/readings.ts";
import type { NativePr, StatusInput } from "./input.ts";

/** The pull request's glyph state, from the review state Claude's own badge reports. */
const prKind = (reviewState: string | undefined): PrKind =>
  reviewState === "draft" ? "draft" : "open";

/** Claude's pull request as the branch block draws it. */
export const prRef = (pr: NativePr | undefined): PrRef | null =>
  pr ? { url: pr.url ?? "", number: pr.number, state: prKind(pr.reviewState) } : null;

/**
 * What the line draws for one session. `git` is the checkout as it was read (`null` for a folder
 * that is no repository), and `home` decides how the path is shortened.
 */
export const footerInput = (
  input: StatusInput,
  git: GitState | null,
  home: string,
): FooterInput => {
  const folder = input.cwd ? splitPath(input.cwd, home) : undefined;
  const name = sanitizeLabel(input.model?.name ?? input.model?.id ?? "");
  const effort = effortPart(input.effort);
  const context = contextPart(input.context?.percent, input.context?.window ?? 0);
  const pr = prRef(input.pr);

  return {
    model: {
      id: "model",
      text: name || "no model",
      // The squeezed form is sized to the row, so it is measured in cells: a host's own alias
      // carries no control character into it either.
      ...(name
        ? {
            short: sanitizeLabel(
              modelAlias({ name: input.model?.name, id: input.model?.id ?? "" }),
            ),
          }
        : {}),
      // The model is the one word the line exists for: it reads in the terminal's own colour.
      role: "text",
      bold: true,
    },
    ...(effort ? { effort } : {}),
    // The share of the model's window, beside the meters: absent, not zero, until a reply landed.
    readings: context ? [context] : [],
    ...(input.costUsd === undefined
      ? {}
      : { cost: { id: "cost", text: formatCost(input.costUsd) } }),
    ...(folder
      ? {
          path: {
            id: "path",
            text: folder.parent + folder.name,
            short: folder.name,
            role: "text",
            spans: [
              { text: folder.parent, role: "dim" as const },
              { text: folder.name, role: "text" as const },
            ],
          } satisfies Part,
        }
      : {}),
    git: (mode: BranchMode) => (folder ? branchPart(git, pr, mode, folder.name) : null),
  };
};
