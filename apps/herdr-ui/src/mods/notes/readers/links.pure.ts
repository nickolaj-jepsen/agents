// Which links of a note the Markdown view hands to the system. A note is text an agent wrote, often
// from web pages: a `file:` or `vscode:` link would start whatever is registered for it.

/** Whether `url` is a web or mail address: the only kinds a click in a note opens. */
export const openable = (url: unknown): boolean => /^(?:https?|mailto):/i.test(String(url).trim());
