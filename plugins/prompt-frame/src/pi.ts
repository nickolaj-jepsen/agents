/**
 * The frame around pi's prompt: the editor's top border naming the session, the terminal title and
 * the readings that go on the border's other end. The pieces are the frame's own (`./pi/`); what a
 * control does belongs to the plugin that draws the experience, and is invoked through
 * `@agents/actions` rather than copied here.
 *
 * The line under the editor is not this app's: `plugins/footer` draws it, offers the readings the
 * border shows, and needs no frame beside it. A session with the frame alone keeps its border, its
 * label and its title, and the border reads the window's share itself.
 *
 * Only the session a person started draws it: a headless session, and a plugin manifest that does
 * not offer its tools to subagents, leave it out.
 */
import type { ExtensionAPI, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { liveFrame } from "./lib/frame.ts";
import { createActions, type ChromeAction } from "./pi/actions.ts";
import { createBorder } from "./pi/border.ts";
import { PromptEditor, type Painters } from "./pi/editor.ts";
import { createEditorHooks, publishEditorHooks } from "./pi/editor-hooks.ts";
import { createIdentity } from "./pi/identity.ts";
import { createMeasurements } from "./pi/measurements.ts";
import { createReadings } from "./pi/readings.ts";
import { createState } from "./pi/state.ts";
import { createTitle } from "./pi/title.ts";
import { createUserWait } from "./pi/user-wait.ts";

// pi's root types omit EditorFactory, so it comes from the one API that takes it.
type EditorFactory = NonNullable<Parameters<ExtensionUIContext["setEditorComponent"]>[0]>;

export default function promptFrame(pi: ExtensionAPI) {
  const state = createState();
  const userWait = createUserWait(pi);
  const identity = createIdentity(pi, userWait);
  // The editor's hooks are offered at load and again whenever a listener asks: spellfix may load
  // before or after this, and it decorates whichever editor the session builds.
  const hooks = createEditorHooks();
  publishEditorHooks(pi, hooks);

  // Registered before the pieces, so their handlers already see the session. pi builds a fresh
  // runtime, and so a fresh instance of this, for every session.
  pi.on("session_start", (_event, ctx) => {
    state.ctx = ctx;
    state.live = liveFrame(ctx.mode, ctx.hasUI);
  });

  const actions = createActions(state);

  /** What a control on the top border does, by the name its region carries. */
  const controls: Record<string, ChromeAction> = {
    tools: actions.tools,
    thinking: actions.thinking,
    tree: actions.tree,
  };

  // The footer measures the session once and offers what the border draws; with no footer, the
  // border takes the window's share itself. It asks at each draw and then says what of it fitted, so
  // a reading this row had no room for stays the footer's to draw.
  const readings = createReadings(pi, state);
  const measurements = createMeasurements(pi, state);

  createTitle(pi, state, identity, userWait);
  const border = createBorder(state, identity);
  const painters: Painters = {
    top: (width, hidden, paint, status) => {
      const given = readings.forBorder();
      const top = border.drawTop(width, hidden, paint, status, measurements.levels(given));
      given.drew?.(top.drawn);
      return top;
    },
  };

  const factory: EditorFactory = (tui, theme, keybindings) => {
    const editor = new PromptEditor(tui, theme, keybindings, state, painters, hooks, controls);
    state.tui = tui;
    state.editor = editor;
    return editor;
  };

  // pi puts its default editor back when a session ends, so this installs once per session.
  pi.on("session_start", (_event, ctx) => {
    if (state.live && ctx.ui.getEditorComponent() !== factory) ctx.ui.setEditorComponent(factory);
  });
  pi.on("session_shutdown", () => {
    // Until pi swaps it out, the editor draws plainly rather than through a dead ctx, and the
    // bridge hands no decorator an editor whose session is gone.
    state.live = false;
    state.tui = undefined;
    state.editor = undefined;
    hooks.attach(undefined);
  });
}
