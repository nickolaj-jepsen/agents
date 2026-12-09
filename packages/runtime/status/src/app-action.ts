/**
 * A control that runs one of pi's own keybinding actions, or says what to press when no handler
 * is there for it. Where the handler is found and how the notice is prefixed are the caller's.
 */

/** What an action needs of pi's context: a way to tell the person something. */
export type Notifier = {
  ui: { notify(message: string, type?: "info" | "warning" | "error"): void };
};

/**
 * `find` looks the handler of an action up (the editor's own, or the focused component's); `prefix`
 * names the plugin in the notice. `hint` is pi's default key, or the sentence to print for an action
 * pi binds no key to.
 */
export const appActionFor =
  <Id extends string>(find: (id: Id) => (() => void) | undefined, prefix: string) =>
  (id: Id, hint: string) =>
  (ctx: Notifier): void => {
    const handler = find(id);
    if (handler) handler();
    else ctx.ui.notify(`${prefix}: ${hint}`, "info");
  };
