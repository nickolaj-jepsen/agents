/**
 * Claude's native input as the footer's parts: the same words, colours and priority ladder pi's
 * footer draws, with the data Claude actually reports. Nothing is invented to fill a gap — a
 * harness that reports no provider, no second provider's status and no speed leaves those parts out
 * — and nothing here names a control, because a native status line is informational and reaches no
 * action.
 *
 * A machine may add three words of its own (`./config.ts`): the profile the session is on, fast mode,
 * and a plan's rate-limit windows. They take the slots the shared ladder already has — the profile
 * where the provider would lead, fast mode among the statuses after the effort, the windows among
 * the alarms beside the cost — so the model and the checkout stay the last things to give way.
 *
 * A label the host wrote (the model's display name, a branch, a folder) is somebody else's text:
 * every part that carries one is sanitised before it lands on the row.
 */
import { folderName, formatCost, sanitizeLabel, splitPath } from "@agents/status/format.ts";
import type { BranchMode, FooterInput, Part } from "@agents/status/footer.ts";
import { branchPart, type GitState, type PrKind, type PrRef } from "@agents/status/git.ts";
import { modelAlias } from "@agents/status/model-names.ts";
import { contextPart, effortPart } from "@agents/status/readings.ts";
import { NEUTRAL, type FooterConfig } from "./config.ts";
import type { NativePr, RateWindow, StatusInput } from "./input.ts";

/** What a row is drawn for: the session's home, its configuration, and the machine's own words. */
export type FooterEnv = {
  /** The session's home, which decides how the checkout's path is shortened. */
  home: string;
  /** What the machine chose to add to the row; the neutral configuration adds nothing. */
  config?: FooterConfig;
};

/** The pull request's glyph state, from the review state Claude's own badge reports. */
const prKind = (reviewState: string | undefined): PrKind =>
  reviewState === "draft" ? "draft" : "open";

/** Claude's pull request as the branch block draws it. */
export const prRef = (pr: NativePr | undefined): PrRef | null =>
  pr ? { url: pr.url ?? "", number: pr.number, state: prKind(pr.reviewState) } : null;

/** The profile badge: the word a machine calls the account this session is on. */
const profilePart = (config: FooterConfig): Part | undefined => {
  const text = config.profile ? sanitizeLabel(config.profile) : "";
  return text ? { id: "profile", text, short: text, role: "warning" } : undefined;
};

/** Fast mode, named plain after the effort, only when the host is in it and the machine asks. */
const fastPart = (config: FooterConfig, fast: boolean | undefined): Part | undefined =>
  config.fast && fast ? { id: "fast", text: "fast" } : undefined;

/**
 * The five-hour and weekly windows, from the fill the machine calls worth a word. The five-hour one
 * carries the wall clock it resets at, which is when a person can spend again.
 */
const limitAlarms = (windows: StatusInput["limits"], config: FooterConfig): Part[] => {
  const warn = config.limits?.warn;
  if (warn === undefined || windows === undefined) return [];
  const part = (
    id: string,
    label: string,
    window: RateWindow | undefined,
    clock: boolean,
  ): Part[] =>
    window === undefined || window.percent < warn
      ? []
      : [
          {
            id,
            text: `${label} ${Math.floor(window.percent)}%${
              clock && window.resetsAt !== undefined ? ` ↻${wallClock(window.resetsAt)}` : ""
            }`,
            role: "warning",
          },
        ];
  return [
    ...part("limit-5h", "5h", windows.fiveHour, true),
    ...part("limit-7d", "7d", windows.sevenDay, false),
  ];
};

/** An epoch second as the local wall clock a person reads, `HH:MM`. */
const wallClock = (epochSeconds: number) => {
  const date = new Date(epochSeconds * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/**
 * What the line draws for one session. `git` is the checkout as it was read (`null` for a folder
 * that is no repository); the path it was read in, and the folder a branch is compared with, are the
 * real ones — only what the row reads is cleaned.
 */
export const footerInput = (
  input: StatusInput,
  git: GitState | null,
  env: FooterEnv,
): FooterInput => {
  const config = env.config ?? NEUTRAL;
  const folder = input.cwd ? splitPath(input.cwd, env.home) : undefined;
  const name = sanitizeLabel(input.model?.name ?? input.model?.id ?? "");
  const effort = effortPart(input.effort);
  const context = contextPart(input.context?.percent, input.context?.window ?? 0);
  const fast = fastPart(config, input.fast);
  const pr = prRef(input.pr);

  return {
    ...(profilePart(config) ? { provider: profilePart(config) } : {}),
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
    statuses: fast ? [fast] : [],
    alarms: limitAlarms(input.limits, config),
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
    // The folder's real name, not the cleaned one a row shows: a branch spelled like the folder it
    // is checked out in is the folder's word, whatever the row had to leave out of it.
    git: (mode: BranchMode) =>
      input.cwd ? branchPart(git, pr, mode, folderName(input.cwd)) : null,
  };
};
