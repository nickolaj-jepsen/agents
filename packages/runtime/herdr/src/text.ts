/**
 * Text a model or a terminal wrote, made safe to put in a label and to draw: the one sanitiser every
 * value of this package goes through, at both ends.
 */

/**
 * Control characters, every format character (zero-width, bidi, soft hyphen, tags…), the line and
 * paragraph separators, and the fillers that draw as blanks: all become spaces.
 */
export const UNSAFE = /[\x00-\x1f\x7f-\x9f\p{Cf}\p{Zl}\p{Zp}؜ᅟᅠ᠎⠀ㅤﾠ]/gu;

/** A string as plain one-line text: unsafe characters as spaces, trimmed, cut to `max`. */
export const plainText = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(UNSAFE, " ").trim().slice(0, max) : "";

/** What a writer keeps of a string: unsafe characters as spaces, cut to `max`, not trimmed. */
export const written = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(UNSAFE, " ").slice(0, max) : "";

/** A string a reader takes: at most `max` long, unsafe characters as spaces; else null. */
export const bounded = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.length <= max ? v.replace(UNSAFE, " ") : null;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** JSON out of a label value no longer than `max`, or undefined. */
export function parseValue(value: unknown, max: number): unknown {
  if (typeof value !== "string" || !value || value.length > max) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
