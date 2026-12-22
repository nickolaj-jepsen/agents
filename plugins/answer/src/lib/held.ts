/** What a session or a conversation gives back as a round, checked before it is believed. Pure. */
import type { Held } from "./forms.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * Whether `value` is a round: its form, and an answer and a note for each of its items. Another
 * version may have written it, so a round is known by what every version keeps and not by a tag.
 */
export function isHeld(value: unknown): value is Held {
  if (!isRecord(value) || !isRecord(value.form) || !isRecord(value.draft)) return false;
  const { kind, items } = value.form;
  const { answers, notes, step } = value.draft;
  return (
    (kind === "round" || kind === "picks") &&
    Array.isArray(items) &&
    items.length > 0 &&
    items.every((item) => isRecord(item) && Array.isArray(item.options)) &&
    Array.isArray(answers) &&
    Array.isArray(notes) &&
    answers.length === items.length &&
    notes.length === items.length &&
    typeof step === "number"
  );
}
