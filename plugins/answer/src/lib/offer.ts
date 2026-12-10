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
