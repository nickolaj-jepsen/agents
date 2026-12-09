import { atom, read, update } from "claude-code";
import type { EngineInterface, ProcessRunResult, Register, RenderSurface } from "claude-code";

import { guiMenu } from "./claude/gui.tsx";
import {
  asksForFloat,
  drawPopover,
  type FloatRoom,
  FOOTER,
  FOOTER_MENUS,
  nextStart,
  PAGE,
  pressFloats,
} from "./claude/popover.ts";
import { closeOf } from "@agents/kit-frame/contract.ts";
import { chordKey } from "@agents/kit-core/chords.ts";
import {
  forSurface,
  guiOf,
  holdKeys,
  paneFocus,
  paneKey,
  paneOpened,
  paneOptions,
  paneScrollBy,
  type PaneKeys,
} from "@agents/kit-core/paint/host.tsx";
import {
  besideCell,
  clientHit,
  keysHint,
  paintLines,
  ring,
  stack,
} from "@agents/kit-core/paint/claude.tsx";
import { configPath, DETACH } from "@agents/launch/apps.ts";
import {
  buildMenu,
  COMMANDS,
  focusOf,
  GIT_TIMEOUT_MS,
  type Host,
  pressRow,
  SETTLE_MS,
  type PressHost,
  problemsText,
  TITLES,
} from "./lib/gather.ts";
import type { MenuKind, Row } from "./lib/menus.ts";
import {
  CHROME,
  drawMenu,
  followTop,
  hitOf,
  INSET,
  maxTop,
  MORE,
  type Look,
  WHEEL_ROWS,
} from "./lib/screen.ts";

const PANE = "open";

const menu = atom({ plugin: "open", key: "menu" } as const, null);
/** Whether the rest of a long list is shown: a graphical surface lists the first few. */
const showAll = atom({ plugin: "open", key: "showAll" } as const, false);
/** The row the keyboard is on in a terminal, which draws its own focus. */
const focus = atom({ plugin: "open", key: "focus" } as const, null);
/** The terminal list's first line. */
const top = atom({ plugin: "open", key: "top" } as const, 0);
/** Whether the pane has the keyboard, as far as the mod knows. */
const held = atom({ plugin: "open", key: "held" } as const, false);

/** What the terminal drew last: the room the keys move the window in, and the rows that are controls. */
let drawn = { width: 60, height: 10 };
let hits = new Set<string>();
/** The elements the pane's ring was drawn with last, for its keys. */
let paneEls: object | undefined;
let paneSurface: RenderSurface | undefined;
/** When the rows last came or changed, in the engine's time; a press just after is not taken. */
let changedAt = Number.NEGATIVE_INFINITY;
/** A press is being carried out: another is dropped. */
let isBusy = false;
/**
 * The room the engine last gave a `BesidePrompt` cell: the popover's own size. None until the
 * terminal has raised the site, which it does only in its fullscreen layout.
 */
let floatRoom: FloatRoom | undefined;
/** Whether that cell was drawn on a fullscreen terminal: a footer press floats only there. */
let isCellFullscreen = false;
/**
 * The menu floating above the prompt, and the frames that have drawn it. A float no frame has
 * drawn by `FLOAT_WAIT_MS` is not a click swallowed: the pane takes the menu instead.
 */
let floating: { kind: MenuKind; drawn: number } | undefined;
/** The wait on a float's first frame, while it is still owed. */
let floatTimer: { cancel(): void } | undefined;
/** The line of the list the popover shows first: a click on its last row moves it. */
let floatTop = 0;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

let isMacAnswer: Promise<boolean> | undefined;

const runProcess = async (
  $: EngineInterface,
  argv: string[],
  timeoutMs = GIT_TIMEOUT_MS,
  cwd?: string,
): Promise<ProcessRunResult | undefined> => {
  try {
    return await $.process.run(argv, { timeoutMs, ...(cwd ? { cwd } : {}) });
  } catch {
    // The engine rejects both for a command that could not start and for one that ran out of
    // time, and its types give no way to tell them apart. A program that is on `PATH` (or named by
    // a path) did start, so what rejected was its time, and that is a failed result, not a missing
    // program.
    return (await exists($, argv[0])) ? { ...FAILED } : undefined;
  }
};

/** What a command that ran out of time is: a result that is not a success. */
const FAILED: ProcessRunResult & { timedOut: true } = {
  exitCode: 124,
  stdout: "",
  stderr: "timed out",
  timedOut: true,
  isStdoutTruncated: false,
  isStderrTruncated: false,
};

/** Whether a program is there to run: found on `PATH`, or the path it is named by is executable. */
async function exists($: EngineInterface, program: string | undefined) {
  if (!program) return false;
  try {
    const r = await $.process.run(
      ["sh", "-c", 'command -v -- "$1" >/dev/null 2>&1', "sh", program],
      { timeoutMs: GIT_TIMEOUT_MS },
    );
    return r.exitCode === 0;
  } catch {
    return false;
  }
}

const isMac = ($: EngineInterface) =>
  (isMacAnswer ??= runProcess($, ["uname", "-s"]).then((r) => r?.stdout.trim() === "Darwin"));

/**
 * What the shared gathering (`lib/gather.ts`) asks of the mod: the engine runs the commands and
 * reads `open.json`, and a problem in it is a toast, each one in the debug log.
 */
function engineHost($: EngineInterface): Host {
  return {
    run: (argv, timeoutMs, cwd) => runProcess($, argv, timeoutMs, cwd),
    async config() {
      const [home, xdg, mac] = await Promise.all([
        $.env.get("HOME"),
        $.env.get("XDG_CONFIG_HOME"),
        isMac($),
      ]);
      const path = configPath({ HOME: home, XDG_CONFIG_HOME: xdg });
      const text =
        path && (await $.fs.exists(path).catch(() => false))
          ? await $.fs.read(path).catch(() => undefined)
          : undefined;
      return { text, platform: mac ? "mac" : "linux" };
    },
    report(problems) {
      const text = problemsText(problems);
      if (text) $.ui.toast(text, { place: "bar", key: "open-config", priority: "medium" });
      for (const problem of problems) $.ui.log(`open: ${problem}`, { to: "debug" });
    },
  };
}

/** What a press asks besides: the clipboard of the surface pressed on, a detached start, a toast. */
function pressHost($: EngineInterface, surface: RenderSurface): PressHost {
  return {
    ...engineHost($),
    copy: (text) => $.ui.copy({ text, surface }),
    async start(argv, cwd) {
      // Detached: `$.process.run` would wait for a GUI app's output to close.
      const r = await runProcess($, [...DETACH, ...argv], GIT_TIMEOUT_MS, cwd);
      return r?.exitCode === 0;
    },
    say: (text, tone) =>
      $.ui.toast(text, {
        place: "bar",
        key: "open",
        priority: tone === "warning" ? "medium" : "low",
      }),
  };
}

/**
 * How long a popover that was asked for has before the pane takes the menu instead. The engine
 * draws the cell on a frame of its own, and the room it has there is what decides.
 */
const FLOAT_WAIT_MS = 500;

/** The pane's keyboard, as the kit's helpers ask for it: whether it holds the keys is `held`. */
function paneKeys($: EngineInterface): PaneKeys {
  return { id: PANE, isHeld: () => read($, held), hold: (isHeld) => update($, held, () => isHeld) };
}

/**
 * The event as a person's: the kit's focus and scroll steps single that origin out, and this
 * mod's hooks have always taken the others the same way.
 */
const asPerson = <E extends { origin: object }>(e: E) => ({ ...e, origin: { kind: "person" } });

// Not the kit's `isPaneUp`: this one counts a pane the engine lists but did not place, and has
// no `catch` for a failed read.
const isOpen = async ($: EngineInterface) => (await $.ui.panes()).some((p) => p.id === PANE);

async function reset($: EngineInterface) {
  floatTimer?.cancel();
  floatTimer = undefined;
  floating = undefined;
  floatTop = 0;
  await update($, menu, () => null);
  await update($, showAll, () => false);
  await update($, focus, () => null);
  await update($, top, () => 0);
  await update($, held, () => false);
  changedAt = Number.NEGATIVE_INFINITY;
}

async function close($: EngineInterface) {
  await reset($);
  await $.ui.close({ id: PANE });
}

/**
 * Takes the popover away, leaving the pane alone: the menu is forgotten and the cell redrawn
 * empty, while the prompt keeps its draft and its keys.
 */
async function dismissFloat($: EngineInterface) {
  if (!floating) return;
  await reset($);
  await $.ui.invalidate("ui.render");
}

/** Takes the menu away, from whichever room it is in. */
async function dismiss($: EngineInterface) {
  if (floating) return dismissFloat($);
  await close($);
}

/** Puts the keyboard on a row and keeps it in the window. */
async function focusRow($: EngineInterface, id: string) {
  const m = await read($, menu);
  if (!m?.rows) return;
  await update($, focus, () => id);
  const look: Look = { focus: id, held: true, top: await read($, top), isCards: true };
  const next = followTop(m.rows, look, drawn.width, drawn.height);
  await update($, top, () => next);
}

async function moveFocus($: EngineInterface, by: number) {
  const m = await read($, menu);
  const rows = m?.rows ?? [];
  const current = focusOf(m, await read($, focus));
  const at = rows.findIndex((r) => r.id === current);
  const to = rows[clamp(at + by, 0, rows.length - 1)];
  if (to) await focusRow($, to.id);
}

/**
 * Opens a menu, or closes it when it is already up. The pane opens before git
 * answers: one opened after the command hook returned counts as unasked and
 * stays hidden on narrower terminals.
 *
 * `isFloat` is the checkout's own click on a terminal that floats a cell beside the prompt: the
 * same menu, drawn above the prompt from an empty cell, with no pane to open. The pane and the
 * popover are one menu in two rooms, so neither can be up beside the other.
 */
async function show($: EngineInterface, kind: MenuKind, { isFloat = false } = {}) {
  const current = await read($, menu);
  if (isFloat ? floating?.kind === kind : current?.kind === kind && (await isOpen($)))
    return isFloat ? dismissFloat($) : close($);
  if (isFloat) {
    if (await isOpen($)) await $.ui.close({ id: PANE });
  } else if (floating) await dismissFloat($);
  const cwd = await $.session.cwd();
  const title = TITLES[kind];
  await update($, menu, () => ({ kind, title, rows: null }));
  await update($, showAll, () => false);
  await update($, focus, () => null);
  await update($, top, () => 0);
  // Opened with the keyboard: the pane's own. A popover leaves the keys in the prompt.
  await update($, held, () => !isFloat);
  if (isFloat) {
    floating = { kind, drawn: 0 };
    floatTop = 0;
    // The cell is the engine's to draw, on the next frame: ask for one, and watch that it comes.
    await $.ui.invalidate("ui.render");
    watchFloat($, kind);
  } else {
    const opened = await $.ui.open(
      paneOptions({ id: PANE, title, focus: true, closeOnEscape: true, rows: 10 }),
    );
    if (opened.isPlaced) await paneOpened($, paneKeys($));
    else
      $.ui.toast(`The ${title} menu can't show yet: ${opened.reason}`, {
        place: "bar",
        key: "open",
        priority: "medium",
      });
  }
  const built = await buildMenu(engineHost($), kind, cwd);
  // A close or another menu while git answered wins over this one.
  await update($, menu, (m) => (m?.kind === kind && m.rows === null ? built : m));
  changedAt = await $.clock.now();
  if (isFloat) {
    await $.ui.invalidate("ui.render");
    return;
  }
  const shown = await read($, menu);
  const first = focusOf(shown, null);
  if (shown?.kind === kind && shown.rows !== null && first) await focusRow($, first);
}

/**
 * A popover lives in a frame the engine draws after the click, and the room it has there is what
 * decides whether it can hold one. A float that frame has not drawn — the site is absent, or too
 * small — is not a click swallowed: the pane opens on the same menu.
 */
function watchFloat($: EngineInterface, kind: MenuKind) {
  floatTimer?.cancel();
  floatTimer = $.clock.after(FLOAT_WAIT_MS, () => {
    if (floating?.kind !== kind || floating.drawn > 0) return;
    void (async () => {
      floating = undefined;
      await show($, kind);
    })();
  });
}

/**
 * Carries a row's press out; the menu closes unless the row could not run. Not before the rows
 * have stood still for a moment, and not while another press is under way.
 */
async function press(
  $: EngineInterface,
  row: Row,
  surface: RenderSurface,
  { isPointer = false } = {},
) {
  if (isBusy) return;
  // Taken before the first wait, so a second press arriving meanwhile finds it held.
  isBusy = true;
  try {
    // A key pressed twice for the command would otherwise land on the row the screen shows after:
    // a pointer's click on a drawn row is that row, and the pane's own settling is not its guard.
    if (!isPointer && (await $.clock.now()) - changedAt < SETTLE_MS) return;
    if ((await pressRow(pressHost($, surface), row)) === "close") await dismiss($);
  } finally {
    isBusy = false;
  }
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    for (const { name, description } of COMMANDS) {
      await $.command
        .register({ name, description, immediate: true })
        .catch((error) =>
          $.ui.log(`open: /${name} not registered: ${String(error)}`, { to: "debug" }),
        );
    }
    return next(e);
  });

  // The branch's menu. A control that ran this command — the footer's branch — asks for the
  // dropdown, where the engine floats a cell beside the prompt and gives it the room; a person
  // typing `/git` gets the pane it has always opened, as any terminal with no cell to float in.
  // The rows, the notes and the press are the canonical git menu's, unchanged.
  on("command.run", { command: "git" }, async ($, e) => {
    const isFloat = asksForFloat(e, floatRoom);
    await show($, "git", { isFloat });
    return { text: "Opened the git menu." };
  });

  // `ctrl+x o` and `ctrl+x g` open what `/open` and `/git` do, in the pane. No `component`
  // filter: a filter keeps the chord from arriving at the prompt. The `key` matcher keeps every
  // other key from waiting on these hooks.
  for (const [chord, kind] of [
    ["open", "folder"],
    ["git", "git"],
  ] as const)
    on("ui.key", { key: chordKey(chord) }, async ($) => {
      await show($, kind);
      return {};
    }).catch((_$, e, next) => next(e));

  // The checkout's menu, by the same rule: the footer's checkout asks for the dropdown.
  on("command.run", { command: "open" }, async ($, e) => {
    const isFloat = asksForFloat(e, floatRoom);
    await show($, "folder", { isFloat });
    return { text: "Opened the folder menu." };
  });

  // The footer's checkout and branch, pressed: the menu opens here, in the press, and the
  // footer's own `onPress` — which would run `/open` or `/git` — is not reached. A command a mod
  // runs is queued until the session is idle and leaves its lines in the transcript; a press is
  // neither. Without this mod the footer's press still runs the command.
  on("ui.press", { plugin: FOOTER }, async ($, e, next) => {
    const kind = FOOTER_MENUS[e.element];
    if (!kind) return next(e);
    const isFloat = e.surface === "terminal" && pressFloats(isCellFullscreen, floatRoom);
    await show($, kind, { isFloat });
    return { element: e.element };
  });

  // The checkout's menu above the prompt, drawn from a `BesidePrompt` cell that measures 0
  // columns: the room it takes is none, so a plugin's own cell beside this one keeps its columns.
  // The room it is given is what a popover may be drawn in; a menu that floats is drawn from it,
  // the sheet's lines painted by the kit's `Client`. With none open the engine's own drawing stands.
  // The terminal's alone: the desktop's gutter is no room for the menu.
  on("ui.render", { component: "BesidePrompt" }, async ($, e, next) => {
    if (e.surface !== "terminal") return next(e);
    floatRoom = { columns: e.props.floatColumns, rows: e.props.floatRows };
    isCellFullscreen = e.viewport?.isFullscreen === true;
    if (!floating) return next(e);
    const m = await read($, menu);
    const lines = m ? drawPopover(m, floatRoom, floatTop) : undefined;
    if (!lines || !floating) return next(e);
    floating.drawn++;
    floatTimer?.cancel();
    floatTimer = undefined;
    return besideCell($.ui.resolve({ surface: "terminal", component: "BesidePrompt" }), {
      cell: [],
      float: lines,
    });
  });

  // A click in the popover, which the kit's `Client` reads off the pointer and posts: a row's, or
  // Close's. The prompt keeps the keyboard, so this is how a menu above it is picked.
  on("ui.message", async ($, e, next) => {
    const hit = clientHit(e.data);
    if (hit === undefined || !floating) return next(e);
    if (closeOf(hit) === "close") {
      await dismissFloat($);
      return next(e);
    }
    // The popover's list cannot be moved by keys or the wheel — the prompt keeps the first and a
    // `Client` hears neither — so a click on the row that says rows are hidden shows the next.
    if (hit === PAGE) {
      const m = await read($, menu);
      if (m && floatRoom) floatTop = nextStart(m, floatRoom, floatTop);
      await $.ui.invalidate("ui.render");
      return next(e);
    }
    const row = (await read($, menu))?.rows?.find((r) => hitOf(r) === hit);
    // The row's press runs here, in the click's own dispatch. A launch from a `Client` post once
    // never ran (2.1.332, so a tick carried it out). On 2.1.335, in `pnpm drive goto` sessions of
    // the footer's folder and git menus (the stand-in `bin` and a real mouse click each), the
    // launch row (Files) wrote `nautilus <cwd>` to `launched.log`, the url row (Open branch) wrote
    // `xdg-open <url>`, and the copy row (Copy branch name) showed its "Copied" toast; each closed
    // the menu. Claude's menus have no command row (Notes is pi's), so that kind is not probed.
    if (row) await press($, row, e.surface, { isPointer: true });
    return next(e);
  });

  // A draft is being sent: the menu above the prompt has done its work, and the row under it may
  // be redrawn for the turn. The draft itself is never touched by this mod.
  on("turn.start", async ($, e, next) => {
    if (floating) await dismissFloat($);
    return next(e);
  });

  on("ui.close", { id: PANE }, async ($, e, next) => {
    await reset($);
    return next(e);
  });

  // The conversation is over: nothing floats over the next one's prompt, and nothing waits.
  on("session.end", async ($, e, next) => {
    if (floating) await dismissFloat($);
    return next(e);
  });

  on("ui.focus", { requestId: PANE }, async ($, e, next) => {
    // The terminal draws its own focus: the engine's ring is kept off the rows, which it would
    // invert. Its landing says the pane has the keyboard, is a step of the menu's focus, or is
    // a click that puts the focus on the row clicked.
    if (paneSurface !== "terminal") return next(e);
    // A key read with others, which no `ui.key` hook hears, moves the ring itself; a click on a
    // row puts the focus on it.
    await paneFocus(
      paneKeys($),
      asPerson(e),
      (by) => moveFocus($, by),
      (hit) => hits.has(hit) && focusRow($, hit),
    );
    return {};
  }).catch((_$, e, next) => next(e));

  // The pane's keys move the menu's focus, press it or press a row by its digit (`ring` and
  // `ringKey` in the kit); the rest go on.
  on("ui.key", { component: "Pane", requestId: PANE }, async ($, e, next) => {
    const passed = paneKey(paneKeys($), e, paneEls, (by) => moveFocus($, by));
    return passed ? next(passed) : {};
  }).catch((_$, e, next) => next(e));

  // The wheel moves the terminal list's window.
  on("ui.scroll", { requestId: PANE }, async ($, e, next) => {
    if (paneSurface !== "terminal") return next(e);
    const rows = (await read($, menu))?.rows;
    if (rows) {
      const by = paneScrollBy(asPerson(e), WHEEL_ROWS) ?? 0;
      const max = maxTop(rows, await read($, held), drawn.width, drawn.height);
      await update($, top, (t) => clamp(t + by, 0, max));
    }
    return {};
  }).catch((_$, e, next) => next(e));

  // What the person types goes to the prompt, which then has the keyboard.
  on("prompt.edit", async ($, e, next) => {
    await holdKeys(paneKeys($), false);
    return next(e);
  });
  on("prompt.change", async ($, e, next) => {
    if (e.origin.kind !== "plugin") await holdKeys(paneKeys($), false);
    return next(e);
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    paneSurface = e.surface;
    const els = $.ui.resolve(e);
    const m = await read($, menu);
    const isAll = await read($, showAll);
    /** A press on a control of the screen: a row, `more`, or the frame's Close. */
    const pressHit = async (hit: string) => {
      if (closeOf(hit) === "close") return close($);
      if (hit === MORE) return update($, showAll, () => true);
      const row = (await read($, menu))?.rows?.find((r) => hitOf(r) === hit);
      if (row) await press($, row, e.surface);
    };
    return forSurface(e, {
      tui: async () => {
        // A docked pane keeps a cell from the engine's divider; an inline one has its box's.
        const pad = e.props.placement === "inline" ? 0 : 1;
        const width = Math.max(20, e.props.bodyColumns - pad);
        drawn = { width, height: Math.max(CHROME + 1, e.props.scroll.bodyRows) };
        hits = new Set(m?.rows?.filter((r) => r.action).map(hitOf));
        const isHeld = await read($, held);
        const look: Look = {
          focus: focusOf(m, await read($, focus)),
          held: isHeld,
          top: await read($, top),
          isCards: true,
        };
        const screen = drawMenu(m, look, width, drawn.height);
        const rows = m?.rows ?? [];
        paneEls = els;
        return stack(
          els,
          ring(
            els,
            async () => {
              const now = await read($, menu);
              const at = focusOf(now, await read($, focus));
              const row = now?.rows?.find((r) => r.id === at);
              if (row) await press($, row, e.surface);
            },
            rows.slice(0, 9).map((row, i) => ({
              key: String(i + 1),
              press: () => press($, row, e.surface),
            })),
          ),
          screen.head
            ? paintLines(els, [screen.head], { press: pressHit, width, indent: pad })
            : null,
          paintLines(els, screen.body, {
            press: pressHit,
            width: width - INSET,
            indent: pad + INSET,
          }),
          // The hint says where the keys are while they are not here; else the pane's own.
          isHeld && screen.hint.length === 0
            ? null
            : (keysHint(els, isHeld, false, pad + INSET) ??
                paintLines(els, screen.hint, { width: width - INSET, indent: pad + INSET })),
        );
      },
      gui: async () => guiMenu(guiOf(els, e, pressHit), m, isAll),
    });
  });
};
