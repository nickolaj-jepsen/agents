/**
 * The checkout actions, invoked by a plugin that draws a control for one but owns none of them.
 *
 * A frame around pi's editor offers the folder, the git menu and the notes, and its controls must
 * do what the commands do: `/open`, `/git` and `/notes` are registered by the plugin that draws
 * each experience (`plugins/open` and `plugins/notes`), and a second registration of the same name would
 * be two owners whose rows could drift. So a frame keeps no copy: a control invokes the command the
 * owner registered, through pi's own command path, and the person gets the same sheet, the same
 * rows and the same words a typed command gives.
 *
 * Dispatch is pi's command path and not a prompt: no turn starts and the draft in the prompt is
 * left as it was, which is what a person clicking a control beside their half-written prompt
 * expects. A name that only a prompt template or a skill has is refused, since pi would expand it
 * into a prompt to the model instead.
 *
 * A control that was clicked hands the owner where it was clicked, so the owner can put its menu
 * under that control rather than in the middle of the screen: the invocation carries it, and the
 * owner takes it while handling the command. A command nobody clicked — one the person typed, or a
 * key a frame binds — carries none, and the owner keeps its usual place.
 */

/** A command as pi's list gives it: its name, and where it came from (`extension`, `prompt`, `skill`). */
export type Command = { name: string; source: string };

/** What invoking an action asks of pi: what is registered, and the command path that runs it. */
export type ActionHost = {
  getCommands(): readonly Command[];
  sendUserMessage(text: string, options: { expandPromptTemplates: boolean }): void;
};

/** The actions of a checkout: the folder, its forge, and its notes, each with one owner. */
export const ACTIONS = ["open", "git", "notes"] as const;

export type Action = (typeof ACTIONS)[number];

/**
 * Where the control that asked for an action was: the column it was clicked in, and the width of
 * the row it sits on, both in terminal cells. The owner reads them to stand its menu under the
 * click and keep it inside the screen.
 */
export type ClickAnchor = { column: number; columns: number };

/**
 * How long a click waits for the command it dispatched. pi runs a dispatched command a promise
 * after the call, so the value cannot be cleared on return; it is dropped as stale instead, which
 * also keeps a click whose owner never handled it from reaching the next `/open` a person types.
 */
const CLICK_TTL_MS = 2000;

/**
 * The click waiting for its command: one at a time, since pi runs one command at a time.
 *
 * It is kept on the process and not in this module, because every plugin bundles its own copy of
 * this file: the frame that was clicked and the plugin that owns the action are two bundles, so a
 * module-level value would be written in one and looked for in the other. Plain data only, and the
 * one key a symbol gives, so two copies cannot disagree about it.
 */
const CLICK = Symbol.for("agents.actions.click");
type Waiting = { action: Action; anchor: ClickAnchor; at: number };
const waitingFor = globalThis as typeof globalThis & { [CLICK]?: Waiting };

/**
 * Runs `/<action>` the way its own command does, and returns whether a plugin was there to run it:
 * false when none registered it, so the caller can say which part of its frame has nothing behind
 * it.
 *
 * `options.click` says where the control that invoked it was clicked, for an owner that draws its
 * menu under that control. Nothing is carried for an action that no plugin owns.
 */
export const invokeAction = (
  host: ActionHost,
  action: Action,
  options?: { click?: ClickAnchor },
): boolean => {
  const owned = host.getCommands().some((c) => c.name === action && c.source === "extension");
  waitingFor[CLICK] =
    owned && options?.click ? { action, anchor: options.click, at: Date.now() } : undefined;
  if (!owned) return false;
  host.sendUserMessage(`/${action}`, { expandPromptTemplates: true });
  return true;
};

/**
 * The click that asked for `action`, for the run it starts: taken as it is read, so the next run
 * finds nothing, and nothing at all once it has aged out, or when it was another action's.
 */
export const takeClickAnchor = (action: Action): ClickAnchor | undefined => {
  const waiting = waitingFor[CLICK];
  if (!waiting || waiting.action !== action) return undefined;
  waitingFor[CLICK] = undefined;
  return Date.now() - waiting.at <= CLICK_TTL_MS ? waiting.anchor : undefined;
};
