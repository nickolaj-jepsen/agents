/**
 * Two words a session's row says only when there is something to say: the state of the prompt
 * cache, and the permission mode. One builder for each, returning the part or nothing, so both
 * harnesses use one id, one role and one "only when bad" rule: pi's low hit rate and Claude's
 * expired cache are the same `cache` alarm, and a mode the person left at its default is silent.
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

/** The words for the permission modes that are not the default, as settings spell the mode. */
export const MODE_WORDS: Record<string, { text: string; role: Role }> = {
  plan: { text: "plan", role: "text" },
  acceptEdits: { text: "accept edits", role: "text" },
  auto: { text: "auto", role: "text" },
  dontAsk: { text: "don't ask", role: "warning" },
  bypassPermissions: { text: "bypass", role: "error" },
};

/** The permission mode as plain text, absent in the default mode and in one this does not know. */
export const modeWord = (mode: string | undefined): Part | undefined => {
  const word = mode === undefined ? undefined : MODE_WORDS[mode];
  return word ? { id: "mode", text: word.text, role: word.role } : undefined;
};
