/**
 * The pi half of open: /open and /git. What a menu holds and what a press does are the shared
 * gathering's (`./lib/gather.ts`), the one Claude Code's mod runs; this gives it node, and draws
 * the menu. A command the person types draws it in a sheet standing on the prompt; a control that
 * was clicked — the footer row's checkout or its branch — draws it as a dropdown under that control
 * instead, in the same rows and with the same presses. Outside pi's terminal UI the menu is a
 * notice in words.
 */
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import {
  ACTIONS,
  invokeAction,
  takeClickAnchor,
  type Action,
  type ClickAnchor,
} from "@agents/actions/invoke.ts";
import type { TUI } from "@earendil-works/pi-tui";
import {
  buildMenu,
  COMMANDS,
  menuText,
  openArgumentCompletions,
  planRequested,
  pressRow,
  problemsText,
  TITLES,
  type Host,
} from "./lib/gather.ts";
import { withNotesRow, type MenuKind, type Menu, type Row } from "./lib/menus.ts";
import { nodeHost, nodePressHost } from "./pi/host.ts";
import { dropdownOptions, dropdownSize, MenuDropdown } from "./pi/dropdown.ts";
import {
  MenuSheet,
  PromptMark,
  rowsFromPrompt,
  sheetOptions,
  type Pressed,
  type Said,
} from "./pi/sheet.ts";

/** The widget's key: the empty mark above the prompt that the menu stands on, while one is open. */
const WIDGET = "open";

/**
 * How long after the menu opened a second click on the control that opened it counts as one meant
 * to close it. A double click lands within this, and its second click is not a dismissal.
 */
const REOPEN_GUARD_MS = 400;

/** What both drawings of the menu are: the rows come when they are found, and one line may be said. */
type Drawing = { show(menu: Menu): void; say(said: Said): void };

export default function open(pi: ExtensionAPI) {
  /** Closes the menu that is open, if any. */
  let closeOpen: (() => void) | undefined;
  /** The run of the command whose menu is open, so one menu may replace another. */
  let running: Promise<void> | undefined;
  /** The command that opened the menu up, so a click on its own control closes it. */
  let opened: string | undefined;
  /** When it opened, so the second click of a double click is not taken for a dismissal. */
  let openedAt = 0;

  /** The menu as words, where pi draws no terminal UI. */
  async function tell(ctx: ExtensionCommandContext, kind: MenuKind) {
    const report: Host["report"] = (problems) =>
      ctx.ui.notify(problemsText(problems) ?? "", "warning");
    const menu = await buildMenu(nodeHost(report), kind, ctx.cwd);
    ctx.ui.notify(menuText(kind === "folder" ? withNotesRow(menu) : menu), "info");
  }

  /**
   * Runs the checkout action another plugin owns, through pi's own command path. The notes are the
   * notes plugin's experience: `/open plan` and the folder menu's Notes row lead to it rather than
   * drawing a second one.
   */
  function runAction(ctx: ExtensionCommandContext, name: Action): boolean {
    if (invokeAction(pi, name)) return true;
    ctx.ui.notify(`open: no /${name} plugin is installed`, "warning");
    return false;
  }

  /**
   * Opens the menu: in a sheet standing on the prompt, or — when a control was clicked — as a
   * dropdown under that control. Both carry the same rows and the same presses; only the drawing
   * and where it stands differ.
   */
  async function showMenu(ctx: ExtensionCommandContext, kind: MenuKind, clicked?: ClickAnchor) {
    if (ctx.mode !== "tui") return tell(ctx, kind);
    // One at a time: the open menu has the keyboard, so another can only come from elsewhere.
    if (closeOpen) return;
    // The mark above the prompt: the menu finds the rule it stands on by it. Mounted only while the
    // menu is open, and drawing no row, so a session without one is unchanged.
    let mark: PromptMark | undefined;
    ctx.ui.setWidget(WIDGET, () => {
      mark = new PromptMark();
      return mark;
    });
    let surface: TUI | undefined;
    // A row that names another plugin's command: taken here, run once the menu is out of the way.
    let pending: Action | undefined;
    // The menu as it is: no rows until they are found, which is what the dropdown's width follows.
    let current: Menu = { kind, title: TITLES[kind], rows: null };
    // What open.json got wrong is said in the menu: pi's notices go to the transcript, behind it.
    let drawing: Drawing | undefined;
    const report: Host["report"] = (problems) => {
      const text = problemsText(problems);
      if (text) drawing?.say({ text, tone: "warning" });
    };
    // The prompt and what is under it are measured once for a render, which asks several times.
    let measured: number | undefined;
    const below = () => {
      if (measured === undefined) {
        measured = (surface && mark && rowsFromPrompt(surface, mark)) || 0;
        queueMicrotask(() => {
          measured = undefined;
        });
      }
      return measured;
    };
    const pressed = async (row: Row): Promise<Pressed> => {
      const said: Said[] = [];
      const host = nodePressHost(
        pi,
        report,
        (text, tone) => said.push({ text, tone }),
        (command) => {
          // Only a command a plugin registered can run. An absent owner is answered here, before
          // the menu closes, so `pressRow` keeps it open and the person reads which part of the menu
          // has nothing behind it — the same answer `invokeAction` gives after the fact, but while
          // there is still a menu to say it in.
          const named = ACTIONS.includes(command as Action) ? (command as Action) : undefined;
          const owned =
            named !== undefined &&
            pi.getCommands().some((c) => c.name === named && c.source === "extension");
          pending = owned ? named : undefined;
          return owned;
        },
      );
      return { outcome: await pressRow(host, row), said };
    };
    const title = TITLES[kind];
    try {
      const said = await ctx.ui.custom<Said[] | undefined>(
        (tui, theme, _keybindings, done) => {
          surface = tui;
          closeOpen = () => done(undefined);
          openedAt = Date.now();
          const drawn = clicked
            ? new MenuDropdown(tui, theme, current, { below, done, press: pressed })
            : new MenuSheet(tui, theme, current, { below, done, press: pressed });
          drawing = drawn;
          void buildMenu(nodeHost(report), kind, ctx.cwd).then(
            (menu) => {
              current = kind === "folder" ? withNotesRow(menu) : menu;
              drawn.show(current);
            },
            (error) => {
              current = { kind, title, rows: [], error: String(error) };
              drawn.show(current);
            },
          );
          return drawn;
        },
        clicked
          ? {
              overlay: true,
              // The dropdown hangs under the click, its bottom edge on the row above the footer's,
              // its width following the rows as they arrive and the screen as it is resized.
              overlayOptions: () =>
                dropdownOptions(surface!, clicked, () => dropdownSize(current, clicked)),
            }
          : { overlay: true, overlayOptions: () => sheetOptions(surface!, below) },
      );
      // What a press that closed the menu said, now that the transcript is in sight.
      for (const { text, tone } of said ?? []) ctx.ui.notify(text, tone);
      // The command a row names runs now: the menu is closed, so its own experience has the screen.
      if (pending) runAction(ctx, pending);
    } finally {
      closeOpen = undefined;
      ctx.ui.setWidget(WIDGET, undefined);
    }
  }

  for (const { name, kind, description } of COMMANDS)
    pi.registerCommand(name, {
      description,
      handler: async (args, ctx) => {
        // Where a control that was clicked was, when one asked for this menu: it stands under the
        // click. A typed command carries none, and keeps the sheet in the middle of the screen.
        const clicked = takeClickAnchor(name);
        if (name === "open" && planRequested(args)) {
          runAction(ctx, "notes");
          return;
        }
        const shown = running;
        if (clicked && shown) {
          // One control is up. Clicked again it closes its menu, as its Escape does — unless the
          // press is the second of a double click, which lands while the menu is still opening.
          if (opened === name) {
            if (Date.now() - openedAt > REOPEN_GUARD_MS) closeOpen?.();
            return;
          }
          // Clicked on the other control it swaps menus: the one up goes first, since two overlays
          // at once would leave the first holding the keyboard under the second.
          closeOpen?.();
          await shown.catch(() => undefined);
        }
        const run = showMenu(ctx, kind, clicked);
        running = run;
        opened = name;
        try {
          await run;
        } finally {
          if (running === run) running = undefined;
        }
      },
      // The one argument: `/open plan` is the checkout's notes, as it was before open owned /open.
      ...(name === "open" ? { getArgumentCompletions: openArgumentCompletions } : {}),
    });

  pi.on("session_shutdown", () => closeOpen?.());
}
