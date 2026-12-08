/**
 * What the border's controls do. The two condense toggles and the context pill are pi's own
 * actions, reached through the editor's handlers, so a click reads as one more key and the
 * keybinding stays authoritative.
 *
 * The model, the effort, the checkout and its branch are not the frame's: they sit on the footer
 * (`plugins/footer`), which draws the line under the editor.
 */
import type { AppKeybinding, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ChromeState } from "./state.ts";

/** What a control on the frame does when it is clicked. */
export type ChromeAction = (ctx: ExtensionContext) => void | Promise<void>;

/**
 * Runs one of pi's own keybinding actions, or says what to press when the editor has none: `hint`
 * is pi's default key, or the sentence to print for an action pi binds no key to.
 */
const appAction =
  (state: ChromeState, id: AppKeybinding, hint: string): ChromeAction =>
  (ctx) => {
    const handler = state.editor?.actionHandlers.get(id);
    if (handler) handler();
    else ctx.ui.notify(`chrome: ${hint}`, "info");
  };

export const createActions = (state: ChromeState) => ({
  // The two chips on the editor's top border. Both flip a flag pi already owns, so ctrl+o and
  // ctrl+t keep their meaning and the click reads as one more key.
  tools: ((ctx) => ctx.ui.setToolsExpanded(!ctx.ui.getToolsExpanded())) as ChromeAction,
  thinking: appAction(state, "app.thinking.toggle", "press ctrl+t"),
  // A full window is where the session tree earns its keep, so the context pill opens it. It is
  // pi's own handler, not the slash command: `/tree` is a built-in that only the interactive input
  // path runs.
  tree: appAction(state, "app.session.tree", "pi binds no key to its session tree here"),
});

export type Actions = ReturnType<typeof createActions>;
