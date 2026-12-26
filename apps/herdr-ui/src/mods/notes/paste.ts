// Pasting into an agent's prompt: `pasteInto(terminal, text, cx)` does it, and `pasteActions` is the
// button that names where it goes, with the menu of the other terminals, for a reader's header or a
// list. Herdr has no way to insert text without Enter but the clipboard: the text is put there,
// left there (D2), and pasted into the terminal once it has the keyboard.
import { div, svg, type Context, type Element } from "gpui-kit";
import { Popover, v_flex } from "gpui-base";
import { focused, panes, run, spaces, type PaneInfo } from "herdr";
import type { ReadableTheme } from "./colors.pure.ts";
import type { Said } from "./controller.ts";
import { notesMachine } from "./host.ts";
import {
  fadeSaid,
  pasteFor,
  rememberFocus,
  targetsOf,
  type FocusMemory,
  type NoteAsk,
  type SaidView,
  type Target,
  type Targets,
} from "./paste.pure.ts";
import { ICON } from "./ui.ts";

export interface PastingState {
  busy: number;
  chosen: string | null;
  last: FocusMemory;
  menu: string | null;
}

export interface PasteResult {
  ok: boolean;
  text: string | null;
}

export interface PasteButtonAction {
  id: string;
  label: string;
  icon: string;
  primary: true;
  disabled: boolean;
  tooltip: string | null;
  run: (cx: Context) => void;
}

export interface PasteMenuAction {
  element: Element;
}

export interface PasteActionsResult {
  main: PasteButtonAction;
  menu: PasteMenuAction | null;
}

export interface PasteActionsOptions {
  id: string;
  verb?: string;
  text: (target: Target) => NoteAsk;
  tooltip?: string;
  short?: boolean;
}

/**
 * One paste at a time, for every copy: `busy`, when the one that runs began (0 for none); `chosen`, the terminal picked from the
 * menu, until it is gone; `last`, the terminal and the agent focused last in each space; `menu`,
 * the id of the control whose menu is open.
 */
export const pasting: PastingState = { busy: 0, chosen: null, last: {}, menu: null };

/** How long a paste may hold `busy`: a task Herdr cancelled may never reach its `finally`. */
const BUSY_FOR = 5000;
/** Whether a paste is running, one past `BUSY_FOR` having been given up. */
export const isBusy = (): boolean => pasting.busy !== 0 && Date.now() - pasting.busy < BUSY_FOR;

const world = () => ({ spaces: spaces(), panes: panes(), focused: focused() });

/** Remembers the terminal focused now: the copies call it on their timers. */
export function noticeFocus(): void {
  pasting.last = rememberFocus(pasting.last, world());
}

/** Where a paste goes now, and the others: `targetsOf` over Herdr's spaces, panes and focus. */
export function targets(): Targets {
  noticeFocus();
  const found = targetsOf({
    ...world(),
    chosen: pasting.chosen,
    last: pasting.last,
    notesOn: notesMachine(),
  });
  if (pasting.chosen && found.target?.terminal !== pasting.chosen) pasting.chosen = null;
  return found;
}

/** How long the clipboard is given to hold the text: without it the old contents were pasted. */
const SETTLE = 250;
/** How long a terminal is given to take the keyboard. */
const FOCUS = 1000;

const paneOf = (terminal: string): PaneInfo | undefined =>
  panes().find((p) => p.terminal === terminal);
const runsAgent = (terminal: string): boolean => Boolean(paneOf(terminal)?.program?.agent);

/**
 * Pastes `text`, cleaned, into `target` (`{ terminal, label }`) without pressing Enter, and leaves
 * that terminal the keyboard. Where no agent runs it is one line (`pasteFor`). Resolves with what happened in words, `{ ok, text }`. While one runs a
 * second does nothing (`{ ok: false, text: null }`). If the terminal went away or the keyboard landed
 * elsewhere, nothing is pasted.
 */
export async function pasteInto(
  target: { terminal?: string | null; label: string } | null | undefined,
  text: string | null | undefined,
  cx: Context,
): Promise<PasteResult> {
  if (isBusy()) return { ok: false, text: null };
  if (!target?.terminal) return { ok: false, text: "There is no terminal to paste into." };
  // Before the clipboard is touched: a press on a button of a terminal that just closed loses nothing.
  if (!paneOf(target.terminal))
    return { ok: false, text: `${target.label} has closed: nothing was pasted.` };
  const mine = (pasting.busy = Date.now());
  try {
    const agent = runsAgent(target.terminal);
    const clean = pasteFor(text, agent);
    cx.write_to_clipboard(clean);
    await cx.sleep(SETTLE);
    if (cx.read_from_clipboard() !== clean)
      return { ok: false, text: "Another program took the clipboard: nothing was pasted." };
    if (!paneOf(target.terminal))
      return { ok: false, text: `${target.label} has closed: nothing was pasted.` };
    run("pane.focus", { terminal: target.terminal });
    for (let waited = 0; focused()?.terminal !== target.terminal && waited < FOCUS; waited += 25)
      await cx.sleep(25);
    // Text in the wrong terminal is the one thing this must never do.
    if (focused()?.terminal !== target.terminal || !paneOf(target.terminal))
      return { ok: false, text: `The keyboard didn't reach ${target.label}: nothing was pasted.` };
    if (cx.read_from_clipboard() !== clean)
      return { ok: false, text: "Another program took the clipboard: nothing was pasted." };
    // The agent quit meanwhile: what is left is its shell, which must not get several lines.
    if (agent && !runsAgent(target.terminal))
      return { ok: false, text: `${target.label} has quit: nothing was pasted.` };
    run("terminal.paste");
    return { ok: true, text: `Pasted into ${target.label}.` };
  } finally {
    if (pasting.busy === mine) pasting.busy = 0;
  }
}

/** Where a copy says what happened: under the reader's header, or the panel's notice. */
export function say(view: SaidView<Said>, said: Said | null): void {
  if (view.saying) view.saying.said = said;
  else if (view.panel) view.panel.said = said;
}

/**
 * Runs a paste of `text(target)` from `view` and says what happened there. It is worked out on the
 * press, never on a draw, for the folder the terminal is in by then; null is a file name that can't
 * be pasted as itself (`referenceOf`), and `{ problem }` is a reason in its own words.
 */
export function pasteFrom(
  view: SaidView<Said>,
  cx: Context,
  target: Target | null | undefined,
  text: (target: Target) => NoteAsk,
): void {
  if (isBusy() || !target) return;
  const body = text({ ...target, cwd: paneOf(target.terminal)?.cwd ?? null });
  if (body && typeof body === "object") {
    say(view, { text: body.problem, warn: true });
    cx.notify();
    return;
  }
  if (body == null) {
    say(view, {
      text: "This file's name has characters that can't be pasted safely: nothing was pasted.",
      warn: true,
    });
    cx.notify();
    return;
  }
  cx.spawn(async (taskCx) => {
    const done = await pasteInto(target, body, taskCx);
    if (done.text) {
      const said: Said = { text: done.text, warn: !done.ok };
      say(view, said);
      // A pasted line goes by itself; a warning stays until something else is said.
      if (done.ok)
        fadeSaid(view, said, taskCx.timer.after.bind(taskCx.timer), (notifyCx) =>
          notifyCx.notify(),
        );
    }
    taskCx.notify();
  });
}

/**
 * The paste button and its menu, as reader header actions (`{ id, label, … }`, see reader.ts) and
 * `menu`, `{ element }` with the other terminals, or null when there are none. `text(target)` is what is pasted there, asked
 * on the press. `short` names the terminal by its program only. `verb` names the action ("Paste", "Answer", "Apply").
 */
export function pasteActions(
  view: SaidView<Said>,
  t: ReadableTheme,
  { id, verb = "Paste", text, tooltip, short = false }: PasteActionsOptions,
): PasteActionsResult {
  const { target, others, reason } = targets();
  const main: PasteButtonAction = {
    id,
    // `short`: the terminal's program, without the folder, where the header has no room for both.
    label: target ? `${verb} into ${short ? target.short : target.label}` : `${verb} into…`,
    icon: ICON("terminal"),
    primary: true,
    disabled: !target || isBusy(),
    tooltip: target ? (tooltip ?? "Pastes without pressing Enter") : reason,
    run: (cx) => pasteFrom(view, cx, target, text),
  };
  if (!others.length) return { main, menu: null };
  const open = pasting.menu === id;
  const choices = [target, ...others].filter((choice): choice is Target => choice !== null);
  const menu = Popover.new(`${id}-menu`)
    .anchor("top_right")
    .open(open)
    .on_open_change((next, cx) => {
      pasting.menu = next ? id : null;
      cx.notify();
    })
    .trigger(
      div()
        .id(`${id}-more`)
        .h(24)
        .w(20)
        .flex()
        .items_center()
        .justify_center()
        .rounded(6)
        .cursor_pointer()
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Paste into another terminal")
        .child(svg(ICON("chevron-down")).size(11)),
    )
    .content(
      v_flex()
        .id(`${id}-list`)
        .min_w(220)
        .p(4)
        .rounded(8)
        .border_1()
        .border_color(t.border)
        .bg(t.popover ?? t.background)
        .children(
          choices.map((choice) =>
            div()
              .id(`${id}-to-${choice.terminal}`)
              .px(8)
              .py(4)
              .rounded(6)
              .text_size(12)
              .cursor_pointer()
              .text_color(choice === target ? t.foreground : t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => {
                pasting.chosen = choice.terminal;
                pasting.menu = null;
                cx.notify();
              })
              .child(choice === target ? `${choice.label}  ✓` : choice.label),
          ),
        ),
    );
  return { main, menu: { element: menu } };
}
