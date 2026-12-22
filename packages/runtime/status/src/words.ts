/**
 * The word a session's row says of the prompt cache, only when there is something to say. One
 * builder, returning the part or nothing, so both harnesses use one id, one role and one "only when
 * bad" rule: pi's low hit rate and Claude's expired cache are the same `cache` alarm.
 */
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
