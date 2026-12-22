/**
 * The words beside the offer's title: how many answers are in, then the key that opens the
 * form. The separator belongs to the note, so the title and the note never run together.
 */
export const offerNote = (answered: number, shortcut: string) =>
  `${answered ? ` · ${answered} answered` : ""} · ${shortcut} or /answer`;

/** What a send that sets the round aside says, counting the answers it keeps. */
export const asideNotice = (answered: number) =>
  answered
    ? `${answered} answer${answered === 1 ? "" : "s"} set aside: /answer brings them back.`
    : "Answers set aside: /answer brings them back.";

/** What a new round that takes an answered one's place says of the answers it had. */
export const replacedNotice = (answered: number) =>
  `${answered ? `${answered} answer${answered === 1 ? "" : "s"}` : "Your notes"} set aside for the new questions: once those are sent, /answer brings ${answered === 1 ? "it" : "them"} back.`;

/** A card's field: a write-in, a note, or a question back to the agent. */
export type Field = "write" | "note" | "ask";

/** What the prompt is taking, while it takes a write-in or a note instead of a message. */
export const writingCaption = (field: Field, label: string | undefined) =>
  field === "write"
    ? `Answer to ${label ?? "it"}`
    : field === "ask"
      ? `Ask about ${label ?? "it"}`
      : `Note on ${label ?? "the round"}`;

/** What Enter does while the prompt holds answers to the round's questions. */
export const typedCaption = (answered: number, count: number) =>
  count === 1 ? "Enter sends your answer" : `Enter sends ${answered} of ${count} answers`;
