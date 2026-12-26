import { describe, expect, it, vi } from "vitest";
import type {
  AppKeybinding,
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { takeClickAnchor } from "@agents/actions/invoke.ts";
import { createActions } from "./actions.ts";
import { createState } from "./state.ts";

const makeHost = (commands: { name: string; source: string }[] = []) => {
  const sent: { text: string; options: { expandPromptTemplates: boolean } }[] = [];
  const notifications: { text: string; kind: string }[] = [];
  const pi = {
    getCommands: () => commands,
    sendUserMessage: (text: string, options: { expandPromptTemplates: boolean }) => {
      sent.push({ text, options });
    },
  } as unknown as ExtensionAPI;
  const ctx = {
    ui: {
      notify: (text: string, kind: string) => notifications.push({ text, kind }),
    },
  } as unknown as ExtensionContext;
  return { pi, ctx, sent, notifications };
};

describe("createActions", () => {
  it("runs pi's model picker on editor focus, sends Escape to close another focused dialog, and notifies when unbound", () => {
    const state = createState();
    const { pi, ctx, notifications } = makeHost();
    const actions = createActions(pi, state);

    const openPicker = vi.fn();
    const editor = {
      actionHandlers: new Map<AppKeybinding, () => void>([["app.model.select", openPicker]]),
    };
    state.tui = { requestRender: () => {}, getFocusedComponent: () => editor };

    actions.model(ctx);
    expect(openPicker).toHaveBeenCalledTimes(1);

    // When a non-editor dialog/picker holds focus, clicking model closes it via Escape instead of stacking.
    const handleInput = vi.fn();
    state.tui = { requestRender: () => {}, getFocusedComponent: () => ({ handleInput }) };
    actions.model(ctx);
    expect(handleInput).toHaveBeenCalledWith("\x1b");
    expect(openPicker).toHaveBeenCalledTimes(1);

    // When the editor lacks the binding, notifies with the fallback hint.
    state.tui = {
      requestRender: () => {},
      getFocusedComponent: () => ({ actionHandlers: new Map() }),
    };
    actions.model(ctx);
    expect(notifications.at(-1)?.text).toContain("ctrl+l");
  });

  it("cycles thinking level through the editor handler or prints the shift+tab hint", () => {
    const state = createState();
    const { pi, ctx, notifications } = makeHost();
    const actions = createActions(pi, state);

    const cycle = vi.fn();
    state.tui = {
      requestRender: () => {},
      getFocusedComponent: () => ({
        actionHandlers: new Map<AppKeybinding, () => void>([["app.thinking.cycle", cycle]]),
      }),
    };
    actions.effort(ctx);
    expect(cycle).toHaveBeenCalledTimes(1);

    state.tui = { requestRender: () => {}, getFocusedComponent: () => undefined };
    actions.effort(ctx);
    expect(notifications.at(-1)?.text).toContain("shift+tab");
  });

  it("invokes /open and /git with a click anchor, respects non-click focus guards, and warns when unowned", () => {
    const state = createState();
    const { pi, ctx, sent, notifications } = makeHost([
      { name: "open", source: "extension" },
      { name: "git", source: "extension" },
    ]);
    const actions = createActions(pi, state);

    // Non-click invocation while a non-editor dialog holds focus is ignored.
    state.tui = { requestRender: () => {}, getFocusedComponent: () => ({ dialog: true }) };
    actions.folder(ctx);
    actions.git(ctx);
    expect(sent).toEqual([]);

    // A click still reaches the owner so clicking the same control toggles or swaps overlays.
    actions.folder(ctx, { column: 40, columns: 120 });
    expect(sent.at(-1)).toEqual({ text: "/open", options: { expandPromptTemplates: true } });
    expect(takeClickAnchor("open")).toEqual({ column: 40, columns: 120 });

    actions.git(ctx, { column: 95, columns: 120 });
    expect(sent.at(-1)).toEqual({ text: "/git", options: { expandPromptTemplates: true } });
    expect(takeClickAnchor("git")).toEqual({ column: 95, columns: 120 });
    expect(notifications).toEqual([]);

    // Without an owning extension plugin, warns the user.
    const missing = makeHost([{ name: "open", source: "prompt" }]);
    const missingActions = createActions(missing.pi, state);
    missingActions.folder(missing.ctx, { column: 10, columns: 80 });
    expect(missing.sent).toEqual([]);
    expect(missing.notifications).toEqual([
      { text: "footer: no /open plugin is installed", kind: "warning" },
    ]);
  });
});
