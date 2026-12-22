/**
 * What a Claude Code mod needs around the kit's drawings: guessing nothing about the surface,
 * choosing a drawing by it, opening a pane in the house style, the band's shell, and the keyboard
 * of a pane that draws its own focus. The kit keeps no state and registers no hooks; a mod's
 * hooks call these.
 */
import type { ElementTable, EngineInterface, RenderNode } from "claude-code";
import { cellWidth } from "../lines.ts";
import { tokens } from "../tokens.ts";
import { ctxOf, type Events } from "../surfaces.ts";
import type { Gui, GuiEls, GuiSurface } from "./gui.tsx";
import { ringKey, ringLanding } from "./keys.ts";

/** The parts of a render event the kit reads, whichever component it is for. */
export type HostEvent = {
  surface: string;
  viewport?: { columns: number };
  props?: object;
};

/** Whether the event's surface draws with native controls (Desktop, VS Code, mobile), not cells. */
export const isGui = (e: Pick<HostEvent, "surface">) => e.surface !== "terminal";

/**
 * The context of a `gui.tsx` function, from the event's resolved elements. Call it only where
 * `isGui(e)` holds.
 * @param els What `$.ui.resolve(e)` answered.
 * @param events What a control does: `press` with its `hit`, `input` and `submit` with a field's text.
 * The one reducer a mod wires for both surfaces. A bare function is `press` alone; events left out do nothing.
 */
export const guiOf = (
  els: object,
  e: Pick<HostEvent, "surface">,
  events: ((hit: string) => unknown) | Partial<Events> = {},
): Gui => ({
  ...ctxOf(e.surface as GuiSurface, typeof events === "function" ? { press: events } : events),
  els: els as GuiEls,
});

/** One drawing per surface, each made only when it is the one shown. */
export type Drawings<T> = {
  /** The terminal's. */
  tui: () => T;
  /** Every graphical surface's. */
  gui: () => T;
  /** Replace `gui` on that one surface. */
  desktop?: () => T;
  vscode?: () => T;
  mobile?: () => T;
};

/**
 * The one door through which a mod draws by surface itself: a terminal screen laid out to the
 * cell beside a graphical one built from the kit's `gui.tsx`. Only the chosen drawing runs.
 */
export function forSurface<T>(e: Pick<HostEvent, "surface">, drawings: Drawings<T>): T {
  if (!isGui(e)) return drawings.tui();
  const own = (drawings as Record<string, (() => T) | undefined>)[e.surface];
  return (own ?? drawings.gui)();
}

/**
 * The arguments of `$.ui.open` for a pane: yours, with the house style's (transparent, no fill)
 * added. A pane is always opened through this.
 * @param extra `id`, `title`, `focus`, `rows` and the rest of what the pane takes.
 */
export const paneOptions = <T extends object>(extra: T) => ({
  ...extra,
  backgroundColor: tokens.pane.backgroundColor,
});

// ---- a pane that draws its own focus

/**
 * A pane whose terminal drawing shows its own focus, so the mod tracks whether it holds the
 * keyboard and keeps the engine's ring off its rows. The engine reads `$` handed only to a
 * function named at the top of the module, and state only through an atom it can name there, so
 * the mod makes this in each hook, with `$` inside its closures, over its own atom:
 * @example
 * function paneKeys($: EngineInterface): PaneKeys {
 *   return { id: PANE, isHeld: () => read($, keys), hold: (held) => update($, keys, () => held) };
 * }
 */
export type PaneKeys = {
  /** What `$.ui.open` names the pane. */
  id: string;
  /** Whether the pane holds the keyboard, as far as the engine says: what lights the keys hint. */
  isHeld: () => Promise<boolean>;
  hold: (isHeld: boolean) => unknown;
};

/** What `$.ui.open` takes. */
type PaneArgs = Parameters<EngineInterface["ui"]["open"]>[0];

/** Says whether the pane holds the keyboard. */
export async function holdKeys(pane: PaneKeys, isHeld: boolean) {
  if ((await pane.isHeld()) !== isHeld) await pane.hold(isHeld);
}

/** Whether the pane `id` is drawn, as the engine records it: a band steps aside for it. */
export async function isPaneUp($: EngineInterface, id: string) {
  const panes = await $.ui.panes().catch(() => []);
  return panes.some((p) => p.id === id && p.isPlaced);
}

/** Whether the pane `id` holds the keyboard, as the engine records it. */
export async function isPaneFocused($: EngineInterface, id: string) {
  const panes = await $.ui.panes().catch(() => []);
  return panes.some((p) => p.id === id && p.isFocused);
}

/** Says the pane holds the keyboard once the engine records that it does. */
async function holdIfFocused($: EngineInterface, pane: PaneKeys) {
  if (await isPaneFocused($, pane.id)) await holdKeys(pane, true);
}

/**
 * How long after an open the pane's focus is read again. The engine can record the focus an open
 * gave a frame or more after the open resolves, later on a busy machine, and no `ui.focus` says so
 * then: read once, the pane says "Keys here" while it holds them.
 */
const REREAD_MS = [100, 300, 1000];

/**
 * After an open with `focus` was placed: the pane takes the keyboard, unless a click left it in
 * the prompt, and the engine's record of it, which can come after the open, is read again then.
 * A key's hook has 50 ms to ask for the pane, and past that the engine opens it as unasked, which
 * below 144 columns is not drawn: ask for the pane first, read what it shows while it opens, and
 * call this once the open resolved.
 */
export async function paneOpened($: EngineInterface, pane: PaneKeys) {
  await holdKeys(pane, await isPaneFocused($, pane.id));
  for (const ms of REREAD_MS) $.clock.after(ms, () => void holdIfFocused($, pane));
}

/**
 * Takes the keyboard back for the pane: asking to open the open pane with focus brings it back
 * while the prompt is empty.
 * @param args The open's arguments, `paneOptions` with `focus`.
 */
export async function reclaimPane(
  $: EngineInterface,
  pane: PaneKeys,
  args: () => PaneArgs | Promise<PaneArgs>,
) {
  await $.ui.open(await args()).catch(() => undefined);
  await holdIfFocused($, pane);
}

/** How long after a refused close the keys are taken back: once the engine has moved them to the prompt. */
const RECLAIM_MS = 50;

/**
 * For a `ui.close` hook that refuses the close (an Escape the screen takes as its own): the
 * engine hands the keys to the prompt either way, so the pane takes them back once it has.
 * @param args As `reclaimPane`'s, read when the keys are taken back.
 */
export function reclaimAfterRefusal(
  $: EngineInterface,
  pane: PaneKeys,
  args: () => PaneArgs | Promise<PaneArgs>,
) {
  $.clock.after(RECLAIM_MS, () => void reclaimPane($, pane, args));
}

/**
 * The terminal's step in the pane's `ui.focus` hook, after any of the mod's own: the hook then
 * answers `{}`, which keeps the engine's ring off the rows it would invert. A landing that is a
 * step of the keys read with others, which no `ui.key` hook hears, is `move`; a person's click
 * on a control is `hit`, with the `#n` that tells a control drawn twice apart cut off. Either
 * way the pane now holds the keyboard.
 * @param move A step of the screen's focus: -1 back, 1 on.
 */
export async function paneFocus(
  pane: PaneKeys,
  e: { element?: string; origin: { kind: string } },
  move: (by: -1 | 1) => unknown,
  hit?: (hit: string) => unknown,
) {
  const at = e.element?.replace(/#\d+$/, "");
  const isStep = ringLanding(e.element, await pane.isHeld(), move);
  if (!isStep && at && e.origin.kind === "person") await hit?.(at);
  await holdKeys(pane, true);
}

/**
 * The terminal's step in the pane's `ui.key` hook, after any of the mod's own: the event to pass
 * on (`next`), or `undefined` when the screen took the key and the hook answers `{}`.
 * @param els The elements the pane's `ring` was drawn with last.
 * @param move A step of the screen's focus: -1 back, 1 on.
 * @param isScrolled Whether the engine scrolls the pane's body: the arrows and page keys are
 * passed on to it, and j and k as its scroll's.
 */
export function paneKey<E extends Parameters<typeof ringKey>[0] & { action?: string }>(
  pane: PaneKeys,
  e: E,
  els: object | undefined,
  move: (by: -1 | 1) => unknown,
  isScrolled = false,
): E | undefined {
  if (isScrolled) {
    if (["up", "down", "pageup", "pagedown"].includes(e.key)) return e;
    // A letter passed on as it is is no key of the pane's, and is typed into the prompt, which
    // takes the keyboard with it.
    if (e.key === "j") return { ...e, action: "pane:scrollDown" };
    if (e.key === "k") return { ...e, action: "pane:scrollUp" };
  }
  if (!ringKey(e, els, move)) return e;
  void holdKeys(pane, true);
  return undefined;
}

/**
 * The rows a `ui.scroll` on the terminal's screen moves what it shows by: `rows` a notch of the
 * wheel, else the engine's `by` (a page key). `undefined` when the move is the engine's to make:
 * a body it scrolls (`isScrolled`), or a move a mod asked for.
 */
export function paneScrollBy(
  e: { by: number; pointer?: unknown; origin: { kind: string } },
  rows: number,
  isScrolled = false,
): number | undefined {
  if (isScrolled || e.origin.kind === "plugin") return undefined;
  return e.pointer ? rows * Math.sign(e.by) : e.by;
}

// ---- band

/** Rows left to a mod whose band hook sits above this one, which can't be seen from here. */
export const RESERVED_ROWS = 1;

/**
 * How tall a band stands: as tall as its tallest state (`height`), within what the terminal
 * leaves it, so going from one state to the next moves nothing.
 * @param height The rows the tallest state takes.
 * @param maxRows `e.props.maxRows`.
 * @param reserved Rows kept for another mod's row.
 */
export const bandRows = (height: number, maxRows: number, reserved = RESERVED_ROWS) =>
  Math.max(1, Math.min(maxRows - reserved, height));

/** A run of siblings for the divider and the cells they take. */
export type Slot = { nodes: RenderNode[]; width: number };

export type BandShellOptions = {
  /** Left of the divider, after its lead rule. */
  title?: string;
  /**
   * After the title, before the rule that fills the line: nodes that are siblings of the
   * divider, `columnGap` apart; give their total width.
   */
  right?: Slot;
  /** A graphical surface draws this close control where a terminal draws the filling rule. */
  onClose?: () => unknown;
  /** Everything between the divider and the footer. */
  body: RenderNode;
  /** Last, so its keys keep their row whatever the body holds. */
  footer?: RenderNode;
  /** What only the terminal measures; a graphical surface has no heights in rows. */
  tui: {
    /** Rows the tallest state takes. */
    height: number;
    /** The band's room. @default the event's `props.bodyColumns`, else the viewport's, else 80 */
    columns?: number;
    /** @default the event's `props.maxRows` */
    maxRows?: number;
    /**
     * Rows kept free for another mod's row.
     * @default 1
     */
    reserved?: number;
    /** A blank row between the divider and the body, for a band with room to spare. */
    isRoomy?: boolean;
  };
};

/**
 * The band's shell: a top divider line with a title on the left and a slot after it, the body
 * under it and a footer at the bottom, standing as tall as the tallest state (`bandRows`). On a
 * graphical surface there are no rules of dashes and no heights in rows.
 * @param els What `$.ui.resolve(e)` answered.
 * @param e The `AbovePrompt` render event.
 */
export function bandShell(
  els: Pick<ElementTable<"terminal">, "Box" | "Text" | "Button">,
  e: HostEvent,
  o: BandShellOptions,
): JSX.Element {
  const { Box, Text, Button } = els;
  const isNative = isGui(e);
  const props = (e.props ?? {}) as { bodyColumns?: number; maxRows?: number };
  const rule = tokens.glyph.rule;
  const gap = tokens.keyGap;
  const { height, reserved, isRoomy } = o.tui;
  const columns = Math.max(
    1,
    Math.floor(o.tui.columns ?? props.bodyColumns ?? e.viewport?.columns ?? 80),
  );
  const rows = bandRows(height, o.tui.maxRows ?? props.maxRows ?? height, reserved);
  const used =
    rule.length * 2 + gap + (o.title ? cellWidth(o.title) + gap : 0) + (o.right?.width ?? 0) + gap;
  // A native surface gaps its blocks; a terminal uses one blank row.
  const rowGap = isNative ? ("md" as const) : undefined;
  const divider = (
    <Box columnGap={isNative ? "sm" : gap} flexWrap="wrap">
      {isNative ? null : <Text dimColor>{rule.repeat(2)}</Text>}
      {o.title ? <Text weight="semibold">{o.title}</Text> : null}
      {o.right?.nodes}
      {isNative ? (
        o.onClose ? (
          <Button
            key="quit"
            role="dismiss"
            hotkey="q"
            label="Close"
            onPress={() => o.onClose?.()}
          />
        ) : null
      ) : (
        <Text dimColor>{rule.repeat(Math.max(0, columns - used - 1))}</Text>
      )}
    </Box>
  );
  return (
    <Box
      flexDirection="column"
      rowGap={rowGap}
      minHeight={isNative ? undefined : rows}
      justifyContent="space-between"
    >
      <Box flexDirection="column" rowGap={isNative ? rowGap : isRoomy ? 1 : undefined}>
        {divider}
        {o.body}
      </Box>
      {o.footer}
    </Box>
  );
}

/**
 * Leaves only `plugin`'s own rows in an `AbovePromptList` event: an open form has the band to
 * itself. Return it from the hook in place of `next(e)`'s input.
 * @param e The event's input, with `props.rows`.
 */
export function onlyOwnRows<E extends { props: { rows: readonly { plugin: string }[] } }>(
  e: E,
  plugin: string,
): E {
  const rows = e.props.rows.filter((r) => r.plugin === plugin);
  return { ...e, props: { ...e.props, rows } };
}

/**
 * Leaves out the rows of `plugins` in an `AbovePromptList` event, for what they say is drawn
 * somewhere else. A row left out mounts none of its Buttons, so a key it binds is dead meanwhile.
 * @param e The event's input, with `props.rows`.
 */
export function withoutRowsOf<E extends { props: { rows: readonly { plugin: string }[] } }>(
  e: E,
  plugins: ReadonlySet<string>,
): E {
  const rows = e.props.rows.filter((r) => !plugins.has(r.plugin));
  return { ...e, props: { ...e.props, rows } };
}
