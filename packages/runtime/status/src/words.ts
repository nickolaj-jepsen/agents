/**
 * Two words a session's row says only when there is something to say: the state of the prompt
 * cache, and the permission mode. One builder for each, returning the part or nothing, so both
 * harnesses use one id, one role and one "only when bad" rule: pi's low hit rate and Claude's
 * expired cache are the same `cache` alarm, and a mode the person left at its default is silent.
 *
 * A mode is drawn as Claude's own line under the prompt draws it, less the words around it: its
 * glyph and its name in its colour (`⏵⏵ auto mode on` there is `⏵⏵ auto` here).
 */
import type { Role } from "@agents/kit-core/lines.ts";
import type { Part } from "./line.ts";

/** A hit rate under these is worth a word, and under the second an alarm. */
export const CACHE_WARN_PCT = 90;
export const CACHE_ERROR_PCT = 50;

/**
 * What a host knows of the cache: pi measures a hit rate (`hitPercent`), Claude Code says whether
 * the cache still holds what it wrote (`isCold`: expired, or the last request cached nothing).
 */
export type CacheReading = { hitPercent?: number; isCold?: boolean };

/** `cache cold` or `cache N%`, only when the cache is no longer holding; otherwise nothing. */
export const cacheWord = (reading: CacheReading): Part | undefined => {
  if (reading.isCold) return { id: "cache", text: "cache cold", role: "warning" };
  const hit = reading.hitPercent;
  if (hit === undefined || !Number.isFinite(hit) || hit >= CACHE_WARN_PCT) return undefined;
  return {
    id: "cache",
    text: `cache ${Math.round(hit)}%`,
    role: hit < CACHE_ERROR_PCT ? "error" : "warning",
  };
};

/** Claude's glyph for a mode that lets the model go on without asking: one cell each. */
export const RUN_GLYPH = "\u23f5\u23f5";
/** Claude's glyph for plan mode, where nothing is changed: one cell. */
export const PAUSE_GLYPH = "\u23f8";

/**
 * The words for the permission modes that are not the default, as settings spell the mode: the
 * glyph and the colour Claude's own line gives each.
 */
export const MODE_WORDS: Record<string, { text: string; role: Role }> = {
  plan: { text: `${PAUSE_GLYPH} plan`, role: "plan" },
  acceptEdits: { text: `${RUN_GLYPH} accept edits`, role: "edits" },
  auto: { text: `${RUN_GLYPH} auto`, role: "warning" },
  dontAsk: { text: `${RUN_GLYPH} don't ask`, role: "warning" },
  bypassPermissions: { text: `${RUN_GLYPH} bypass`, role: "error" },
};

/** The permission mode's word, absent in the default mode and in one this does not know. */
export const modeWord = (mode: string | undefined): Part | undefined => {
  const word = mode === undefined ? undefined : MODE_WORDS[mode];
  return word ? { id: "mode", text: word.text, role: word.role } : undefined;
};
