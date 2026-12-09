/**
 * What the row's controls do. The folder and the git menu each have one owner, the plugin that
 * draws the experience (`plugins/open`), so a control here invokes the command its owner registered
 * instead of keeping a copy: a click and a typed command open the same sheet, and a draft in the
 * prompt is left as it was. See `@agents/actions`.
 *
 * The model picker and the thinking cycle are pi's own actions. They are reached through the
 * component that holds the keyboard, which is pi's prompt editor — the row installs no editor and
 * needs no frame beside it: a stock pi editor carries the same handlers the frame's does.
 */
import type {
  AppKeybinding,
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
  invokeAction,
  type Action as CheckoutAction,
  type ClickAnchor,
} from "@agents/actions/invoke.ts";
import { appActionFor } from "@agents/status/app-action.ts";
import type { FooterState } from "./state.ts";

/**
 * What a control on the row does when it is clicked: where the click landed, when there was one, so
 * the menu it opens can stand under the control rather than in the middle of the screen.
 */
export type FooterAction = (ctx: ExtensionContext, clicked?: ClickAnchor) => void | Promise<void>;

/** pi's app keybinding handlers, as the prompt editor carries them. */
type Keyed = { actionHandlers?: Map<AppKeybinding, () => void> };

/**
 * The editor holding the keyboard, whichever drew it, or undefined when something else has it —
 * a picker, a sheet, a dialog: the row's controls stay out of those.
 */
const promptEditor = (state: FooterState): Keyed | undefined => {
  const focus = state.tui?.getFocusedComponent?.() as Keyed | null | undefined;
  return focus && typeof focus.actionHandlers?.get === "function" ? focus : undefined;
};

/**
 * Runs one of pi's own keybinding actions, or says what to press when the prompt has no handler
 * for it: `hint` is pi's default key, or the sentence to print for an action pi binds no key to.
 */
const keyAction = (state: FooterState, id: AppKeybinding, hint: string): FooterAction =>
  appActionFor<AppKeybinding>((key) => promptEditor(state)?.actionHandlers?.get(key), "footer")(
    id,
    hint,
  );

/**
 * Invokes the checkout action another plugin owns, through pi's own command path, saying where the
 * control was clicked: the owner draws its menu under that control, the folder's under the path and
 * the branch's under the branch itself.
 *
 * A click reaches the owner even while its own menu holds the keyboard, which is how a second click
 * on the same control closes that menu and a click on the other control swaps one menu for the
 * other. A control pressed while a picker or a dialog holds the keys stands out of it: the
 * dispatched command would stack a second overlay on one.
 */
const checkout =
  (pi: ExtensionAPI, state: FooterState, action: CheckoutAction): FooterAction =>
  (ctx, clicked) => {
    const focus = state.tui?.getFocusedComponent?.();
    if (focus && !promptEditor(state) && !clicked) return;
    if (!invokeAction(pi, action, clicked ? { click: clicked } : undefined))
      ctx.ui.notify(`footer: no /${action} plugin is installed`, "warning");
  };

export const createActions = (pi: ExtensionAPI, state: FooterState) => ({
  /** Where the session is: the folder in an editor, a terminal or the file manager, and its path. */
  folder: checkout(pi, state, "open"),
  /** The branch, its repository and its pull request: the git menu, under the branch's own cell. */
  git: checkout(pi, state, "git"),
  // pi's own picker. A click while it or any other dialog holds focus closes that instead of
  // stacking the picker on top: pi closes those on Escape without telling anyone.
  model: ((ctx) => {
    const focus = state.tui?.getFocusedComponent?.();
    if (focus && !promptEditor(state)) {
      (focus as { handleInput?(data: string): void }).handleInput?.("\x1b");
      return;
    }
    return keyAction(state, "app.model.select", "press ctrl+l")(ctx);
  }) as FooterAction,
  effort: keyAction(state, "app.thinking.cycle", "press shift+tab"),
});

export type Actions = ReturnType<typeof createActions>;
