/**
 * The row this mod draws where Claude puts its hint under the prompt: pi's footer, part for part,
 * over the data a Claude mod is actually given.
 *
 * What pi's footer has, and what this row draws from the same shared code:
 *
 * | pi | here | from |
 * | --- | --- | --- |
 * | provider | the machine's profile badge, when one is configured, then the permission mode in Claude's glyph and colour unless it is `default` | `$CLAUDE_FOOTER_CONFIG`, `$.state` (`engine`, `mode`) |
 * | model (bold, dim) | the same, and nothing when the host has not said yet | `$.session.model()`, and `turn.step`'s `e.model` |
 * | effort chip (`⚡ medium`) | the same | `turn.step`'s `e.effort`; no other API reports it |
 * | extension statuses | the notices of docfix, spellfix and notes, each a control | the `footer` value each publishes in `$.state` |
 * | cache alarm | `cache cold` when the prompt cache has expired, and the plan's rate-limit windows, when a machine configures a threshold | `$.session.usage().promptCache` and `.rateLimits`, `session.measure`'s |
 * | context (`42% / 200k`) | the same | `$.session.usage().context` |
 * | cost | the same, once something is spent | `$.session.usage().cost`, an estimate |
 * | speed | absent | no reading is exposed |
 * | path, dimmed to its last segment | the same | `$.session.cwd()` and `$HOME` |
 * | branch: its glyph, dirty mark, operation, conflicts and upstream | the same | `gatherGit` (`git status`) |
 * | pull-request glyph | the same | one `gh pr view` per branch, again when its upstream changes, and after a `gh pr` command |
 * | absent | the pull request's checks at the end of the branch block: done over total (led by `✗` and the failed count once one failed), then `✓`, or `✗` and the count, a control of its own | one held `gh pr checks --watch` at a time, restarted after a push, a branch switch or a `gh pr` command |
 *
 * Nothing is filled in for a gap: a reading the host did not report is left out, never drawn as a
 * zero, and a model the host has not named yet is left out too rather than drawn as `no model` — the
 * first frame of a session arrives before the host has answered. Fast mode is a figure the mods API
 * does not report at all, so the row never says it, whatever a configuration asks for; the owner
 * chose that over a second row built to carry it (see `./plan.ts` for the rest of the machine's
 * words, which are the plan's windows and the profile badge). The words, the colours and the order
 * in which a narrow row gives them away are the shared ones (`@agents/status`), so a Claude row and
 * pi's footer say the same thing at the same width.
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
import { branchPart, type Checks, type GitState, type PrRef } from "@agents/status/git.ts";
import { modelAlias } from "@agents/status/model-names.ts";
import {
  NEUTRAL_PLAN,
  planParts,
  type PlanConfig,
  type PlanReadings,
} from "@agents/status/plan.ts";
import { noticeHit, noticePart } from "@agents/status/notice.ts";
import { contextPart, effortPart } from "@agents/status/readings.ts";
import { cacheWord, modeWord } from "@agents/status/words.ts";
import { checksAddress } from "./ci.ts";

/**
 * The address of each control. The layout carries a part's `id` as the hit (`hit: part.action ?
 * part.id : …`), so these are the parts' own ids — which is also what pi's footer presses by.
 */
export const HIT_MODEL = "model";
export const HIT_EFFORT = "effort";
export const HIT_OPEN = "path";
export const HIT_GIT = "branch";
/** The checks' mark, a control of its own inside the branch block when it has an address to open. */
export const HIT_CHECKS = "checks";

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
  /** The checkout's git state in `cwd` (`gatherGit`), or undefined where it is no repository. */
  git?: GitState;
  /** The live context window's share, from `$.session.usage()`: absent until a reply lands. */
  context?: { percent?: number; window?: number };
  /** What the session has cost, from `$.session.usage().cost`: an estimate, not a bill. */
  costUsd?: number;
  /** The plan's windows, from `$.session.usage().rateLimits`: absent off a plan, or unread. */
  limits?: PlanReadings["limits"];
  /** The permission mode, as settings spell it (`$.state`, `plugin: "engine"`): absent until read. */
  mode?: string;
  /** True when the prompt cache has expired or the last request cached nothing (`promptCache`). */
  cacheCold?: boolean;
  /** The branch's pull request checks, as `gh pr checks --watch` last printed them: absent without. */
  checks?: Checks;
  /** The branch's pull request, as `gh pr view` last answered: absent without one, or without `gh`. */
  pr?: PrRef;
};

/** What each plugin published for the row (`@agents/status/notice.ts`), by the plugin's name. */
export type Notices = Readonly<Record<string, unknown>>;

/** The plugins whose notice `row` has room for: their own rows above the prompt are left out. */
export const drawnNotices = (row: FooterLayout, notices: Notices): Set<string> =>
  new Set(
    Object.keys(notices).filter((plugin) => row.regions.some((r) => r.id === noticeHit(plugin))),
  );

/**
 * The parts, in pi's order: what is answering on the left, then the readings, the checkout and its
 * branch on the right. The model keeps pi's own emphasis — bold, in the neutral role — and the
 * effort chip wears the neutral one too, since Claude has no colour of its own for a level.
 *
 * `config` is the machine's own document, and adds the profile badge where a provider would lead and
 * the plan's windows among the alarms; the neutral document adds neither, which is the row everyone
 * gets. No reading is passed for fast mode, because the mods API reports none: the shared words draw
 * it only where a host says the session is in it.
 */
export function footerParts(
  host: HostSnapshot,
  config: PlanConfig = NEUTRAL_PLAN,
  published: Notices = {},
): FooterInput {
  const notices = Object.entries(published).flatMap(
    ([plugin, value]) => noticePart(plugin, value) ?? [],
  );
  const folder = host.cwd ? splitPath(host.cwd, host.home) : undefined;
  const git = host.git ?? null;
  const name = sanitizeLabel(host.model);
  const effort = effortPart(host.effort, { role: "dim", action: HIT_EFFORT });
  const context = contextPart(host.context?.percent, host.context?.window ?? 0);
  const plan = planParts(config, { limits: host.limits });
  const cache = cacheWord({ isCold: host.cacheCold });
  const mode = modeWord(host.mode);
  // The profile badge leads the row, with the permission mode after it; a narrow row gives the
  // badge away first and keeps the mode, in the mode's own colour. Neither is a control: no mods
  // API sets the mode, so shift+tab and the engine's own line above stay the way to change it.
  const provider: Part | undefined =
    mode && plan.profile
      ? {
          id: "mode",
          text: `${plan.profile.text} ${mode.text}`,
          short: mode.text,
          role: mode.role,
          spans: [
            { text: plan.profile.text, role: plan.profile.role },
            { text: " " },
            { text: mode.text, role: mode.role },
          ],
        }
      : (mode ?? plan.profile);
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
    // The badge, and the mode after it, lead the row where the provider would.
    ...(provider ? { provider } : {}),
    // A model the host has not named yet is left out: the row says what it knows, and the words it
    // does not have are not drawn as a `no model` it would have to take back.
    ...(name
      ? {
          model: {
            id: "model",
            text: name,
            // The squeezed form is sized to the row, so it is measured in cells.
            short: sanitizeLabel(modelAlias({ id: host.model })),
            role: "dim" as const,
            bold: true,
            action: HIT_MODEL,
          },
        }
      : {}),
    ...(effort ? { effort } : {}),
    ...(notices.length > 0 ? { notices } : {}),
    // Fast mode is a reading this host never gives, so nothing is drawn for it however the
    // document reads; the plan's windows are drawn from the fill the machine warns at.
    ...(plan.statuses.length > 0 ? { statuses: plan.statuses } : {}),
    ...(cache || plan.alarms.length > 0
      ? { alarms: [...(cache ? [cache] : []), ...plan.alarms] }
      : {}),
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
      // The mark presses on its own only when it has somewhere to go.
      const hit = checksAddress(host.checks, host.pr) !== undefined ? HIT_CHECKS : undefined;
      const part = host.cwd
        ? branchPart(git, host.pr ?? null, mode, folderName(host.cwd), host.checks, hit)
        : null;
      return part ? { ...part, action: HIT_GIT } : null;
    },
  };
}

/** The row at `width` cells: its spans, and the cells each control sits on. */
export const footerRow = (
  host: HostSnapshot,
  width: number,
  config: PlanConfig = NEUTRAL_PLAN,
  notices: Notices = {},
): FooterLayout =>
  layoutFooter(Math.max(1, width), footerParts(host, config, notices), undefined, 0);
