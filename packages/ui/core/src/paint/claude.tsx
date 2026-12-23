/**
 * Paints styled lines for Claude Code's terminal: `Text` runs, a plain `Button` for each control
 * and the engine's own `Markdown` for a block. It also holds what a site needs so the kit's own
 * focus and hover show instead of the engine's: the ring on nothing, the hover fill and the hint
 * for the keyboard. The kit registers no hooks and keeps no state: a mod's hooks call the
 * helpers here and keep the state themselves.
 */
import type { BoxProps, ElementTable } from "claude-code";
import { cellWidth, type Line, type Role, type Span } from "../lines.ts";
import { ctxOf, type Ctx, type Events } from "../surfaces.ts";
import { afterKeys, bindRing, keyAddress, SEAT, type RingKey } from "./keys.ts";
// Type-only: the module itself is loaded by the engine from `dist/kit-lines.js`, never imported.
import type { LinesProps } from "./lines.client.tsx";
import type { RulerProps } from "./ruler.client.tsx";

type Els = Pick<ElementTable<"terminal">, "Box" | "Text" | "Button" | "Markdown"> &
  Partial<Pick<ElementTable<"terminal">, "Image" | "Link" | "Progress">>;
type CellEls = Pick<ElementTable<"terminal">, "Box" | "Client">;

/** The engine colour each role paints in; none is the text colour. */
export const COLOR: Record<Role, string | undefined> = {
  text: undefined,
  dim: undefined,
  accent: "claude",
  success: "success",
  warning: "warning",
  error: "error",
  code: "permission",
  link: undefined,
  border: undefined,
  plan: "planMode",
  edits: "autoAccept",
};

export const isDim = (role: Role | undefined) => role === "dim" || role === "border";

/**
 * The engine inverts a Button under the pointer and offers no way to turn that off. Inverting
 * swaps a cell's two colours, so while a control is hovered each run is given them the other
 * way round: its own colour as the background and this fill as the text. Swapped back by the
 * engine, the words keep their colour and the row sits on the fill: the theme's second
 * background, the well a user message is drawn in.
 */
export const HOVER_FILL = "userMessageBackground";

/**
 * The drawing context of Claude Code's terminal, as the graphical drawings have theirs: what the
 * surface can do, and `press`, `input` and `submit`. Events left out do nothing.
 */
export const terminalCtx = (events: Partial<Events> = {}): Ctx<"claude-terminal"> =>
  ctxOf("claude-terminal", events);

export type PaintOptions = {
  /** Runs with a control's `hit` when it is pressed. Without it nothing is a control. */
  press?: (hit: string) => unknown;
  /**
   * The context, for a caller that has one: its `press` is the controls' unless `press` is given.
   * The `input` and `submit` of a text field are wired where the host's field is built, from the
   * same context.
   */
  ctx?: Ctx<"claude-terminal">;
  /** The room in cells: a control that is whole rows is padded to it, so its fill is one block. */
  width?: number;
  /** The host's text field, for the row an `input` slot keeps: an `Input` element. */
  input?: JSX.Element;
  /** Cells the whole drawing is set in by, from the left. */
  indent?: number;
  /** The `hit` of the control that takes the engine's focus ring when it mounts. */
  autoFocus?: string;
  /** Internal: the addresses already given out, shared by the parts of one pane (`scrollPane`). */
  addresses?: Map<string, number>;
};

/** Consecutive lines of one row-wide control, or one line of none. */
const groups = (lines: readonly Line[]) => {
  const out: { hit?: string; lines: Line[] }[] = [];
  for (const l of lines) {
    const last = out.at(-1);
    if (last && l.hit !== undefined && last.hit === l.hit && !l.slot) last.lines.push(l);
    else out.push({ hit: l.slot ? undefined : l.hit, lines: [l] });
  }
  return out;
};

/** The spans of a row cut where the control they belong to changes. */
const runsOf = (spans: readonly Span[]) => {
  const out: { hit?: string; spans: Span[] }[] = [];
  for (const s of spans) {
    const last = out.at(-1);
    if (last && last.hit === s.hit) last.spans.push(s);
    else out.push({ hit: s.hit, spans: [s] });
  }
  return out;
};

export function paintLines(
  k: Els,
  lines: readonly Line[],
  { press: pressed, ctx, width = 0, input, indent: setIn, autoFocus, addresses }: PaintOptions = {},
): JSX.Element {
  const press = pressed ?? ctx?.press;
  const { Box, Text, Button, Markdown, Image, Link, Progress } = k;
  // The engine refuses a `hover` outside a keyed Box, which only a control has round it.
  const run = (s: Span, key: string, isControl: boolean) => (
    <Text
      key={key}
      color={s.role ? COLOR[s.role] : undefined}
      dimColor={isDim(s.role) || undefined}
      bold={s.bold || undefined}
      italic={s.italic || undefined}
      underline={s.underline || undefined}
      inverse={s.inverse || undefined}
      hover={
        isControl
          ? {
              color: HOVER_FILL,
              backgroundColor: isDim(s.role) ? "inactive" : ((s.role && COLOR[s.role]) ?? "text"),
              dimColor: false,
            }
          : undefined
      }
    >
      {s.text}
    </Text>
  );
  // A Button's address must be its own: the same control drawn again further down is told apart.
  const seen = addresses ?? new Map<string, number>();
  const address = (hit: string) => {
    const n = seen.get(hit) ?? 0;
    seen.set(hit, n + 1);
    return n ? `${hit}#${n}` : hit;
  };
  const control = (hit: string, label: string, body: JSX.Element) => {
    const key = address(hit);
    return (
      <Box key={`hover-${key}`}>
        <Button
          key={key}
          plain
          autoFocus={key === autoFocus ? true : undefined}
          label={label}
          onPress={() => press?.(hit)}
        >
          {body}
        </Button>
      </Box>
    );
  };
  const wordsOf = (spans: readonly Span[]) => spans.map((s) => s.text).join("");
  // One Text holds a control's rows, so a press lands on it wherever it falls.
  const block = (rows: Line[], at: number, isControl = false) => (
    <Text key={`rows${at}`}>
      {rows.flatMap((l, r) => {
        // A blank row holds one space, which its room counts too, or the row would wrap.
        const drawn = l.spans.length ? cellWidth(wordsOf(l.spans)) : 1;
        const room = isControl ? width - drawn : 0;
        return [
          ...(r ? ["\n"] : []),
          // An empty Text takes no row: a blank line holds a space so it keeps its place.
          ...(l.spans.length ? [] : [" "]),
          ...l.spans.map((s, i) => run(s, `${at}-${r}-${i}`, isControl)),
          ...(room > 0 ? [run({ text: " ".repeat(room) }, `${at}-${r}-pad`, isControl)] : []),
        ];
      })}
    </Text>
  );
  return (
    <Box flexDirection="column" paddingLeft={setIn || undefined}>
      {groups(lines).map((g, at) => {
        const [first] = g.lines;
        if (first?.slot?.kind === "input") {
          // The engine's field wraps what is typed only when it has its rows to itself: beside
          // other text, or in a box with a height, it cuts a long value and hides what is
          // typed past it. So it stands alone, set in by the blank start of the lead, and the
          // lead's words (a key) are the field's own label to give.
          const blankLead = first.slot.lead.findIndex((s) => s.text.trim() !== "");
          const indent = first.slot.lead
            .slice(0, blankLead < 0 ? undefined : blankLead)
            .reduce((n, s) => n + cellWidth(s.text), 0);
          return (
            <Box key={`field${at}`} flexDirection="column" paddingLeft={indent}>
              {input}
            </Box>
          );
        }
        if (first?.slot?.kind === "image") {
          const { source, columns, rows, alt } = first.slot;
          // Where the host draws no images the alt text stands in, as the line's spans say.
          if (!Image) return block(g.lines, at);
          const picture = (key: string) => (
            <Image key={key} source={source} columns={columns} rows={rows} alt={alt} />
          );
          // A picture with a `hit` is one Button holding it: the engine marks its focus and
          // hover with a left bar, and the kit's own marks are not drawn for it.
          return first.hit !== undefined && press
            ? control(first.hit, alt, picture(`picture${at}`))
            : picture(`image${at}`);
        }
        if (first?.slot?.kind === "spinner" && Progress) {
          // The engine spins it and draws the label beside it. Where it draws no `Progress` the
          // line's own spans stand.
          // The blank cells the line starts with are set in as they are, less the two the
          // engine's own mark takes.
          let indent = -2;
          for (const s of first.spans) {
            if (s.text.trim() !== "") break;
            indent += cellWidth(s.text);
          }
          return (
            <Box key={`spinner${at}`} paddingLeft={indent > 0 ? indent : undefined}>
              <Progress label={first.slot.label} />
            </Box>
          );
        }
        if (first?.slot?.kind === "link") {
          const { href } = first.slot;
          return (
            <Text key={`link${at}`} dimColor wrap="wrap">
              {g.lines.flatMap((l, r) => [
                ...(r ? ["\n"] : []),
                Link ? (
                  <Link key={`${r}`} href={href} label={wordsOf(l.spans)} />
                ) : (
                  wordsOf(l.spans)
                ),
              ])}
            </Text>
          );
        }
        if (first?.slot?.kind === "markdown")
          return (
            <Box
              key={`slot${at}`}
              paddingLeft={first.slot.indent}
              width={first.slot.indent + first.slot.width}
            >
              <Markdown text={first.slot.text} dimColor={first.slot.isDim || undefined} />
            </Box>
          );
        if (g.hit !== undefined && press)
          return control(
            g.hit,
            g.lines.map((l) => wordsOf(l.spans)).join(" "),
            block(g.lines, at, true),
          );
        const parts = first ? runsOf(first.spans) : [];
        if (!press || parts.every((part) => part.hit === undefined)) return block(g.lines, at);
        // A row of several controls: each its own Button, the words between them plain.
        return (
          <Box key={`row${at}`} flexDirection="row">
            {parts.map((part, p) =>
              part.hit === undefined ? (
                <Text key={`gap${at}-${p}`}>
                  {part.spans.map((s, i) => run(s, `${at}-${p}-${i}`, false))}
                </Text>
              ) : (
                control(
                  part.hit,
                  wordsOf(part.spans),
                  <Text key={`part${at}-${p}`}>
                    {part.spans.map((s, i) => run(s, `${at}-${p}-${i}`, true))}
                  </Text>,
                )
              ),
            )}
          </Box>
        );
      })}
    </Box>
  );
}

/**
 * A pane's lines with a middle the engine scrolls: `head` and `foot` stay put and `body` is a
 * Box with `overflowY="scroll"`, under which the engine draws its own one count row. One scrolling
 * box a tree and no fixed height around it, so call it for the whole pane, and only where
 * `can(ctx, "scrollBody")`: give the body all its lines, and cut no window of its own. A control
 * has one address space for the whole pane, so a `hit` used again in any of the parts is numbered
 * (`#1`) as it would be inside one `paintLines` call.
 */
export function scrollPane(
  k: Els,
  parts: { head?: readonly Line[]; body: readonly Line[]; foot?: readonly Line[] },
  o: PaintOptions = {},
): JSX.Element {
  const { Box } = k;
  const { head = [], body, foot = [] } = parts;
  const opts = { ...o, addresses: o.addresses ?? new Map<string, number>() };
  return (
    <Box flexDirection="column">
      {head.length ? paintLines(k, head, opts) : null}
      <Box key="scroll-body" overflowY="scroll" flexDirection="column">
        {paintLines(k, body, opts)}
      </Box>
      {foot.length ? paintLines(k, foot, opts) : null}
    </Box>
  );
}

/**
 * A block behind the engine's quote border: the rail a card has in a transcript. The kit's rows
 * are drawn inside it, so a pane that draws no rail (a terminal's band) never calls this.
 * @param o `width` is the block's outer width in cells; `rail` the border's weight: `answered`
 * in the success colour, `quiet` dim, `bright` the engine's own.
 */
export function quoted(
  k: Els,
  body: JSX.Element | readonly JSX.Element[],
  o: { key?: string; width?: number; rail: "answered" | "quiet" | "bright" },
): JSX.Element {
  const { Box } = k;
  return (
    <Box
      key={o.key}
      width={o.width}
      flexDirection="column"
      borderStyle="quote"
      borderColor={o.rail === "answered" ? "success" : undefined}
      borderDimColor={o.rail === "quiet" || undefined}
      paddingX={1}
    >
      {body}
    </Box>
  );
}

export {
  isSeatRest,
  keyAddress,
  ringKey,
  ringLanding,
  ringSettled,
  SEAT,
  seated,
  type RingKey,
} from "./keys.ts";

/**
 * The keyboard's half of a terminal site where the kit draws its own focus: nothing here is
 * drawn. The engine's ring stays on nothing, so it inverts no row, and the mod's `ui.key` hook
 * on the site hands each key to `ringKey` with the elements this was drawn with: Tab and the
 * arrows move the kit's focus, Enter runs `enter` and a bound key its `press`. The bound keys
 * are also Buttons that draw nothing, which the engine presses for a key no `ui.key` hook hears
 * (one read with others): a plain Button that shows its own hotkey prints it before its label,
 * so the visible rows cannot carry them. Put it first in the site, so a key read with others
 * lands the ring on one of its own (see `ringLanding`). A pane seated `full` raises no
 * `ui.key`: its keys are the engine's own, so there the ring also draws the seat's buttons
 * (`SEAT`): the engine's ring rests on one that runs `enter`, and a step lands beside it. A
 * band row draws the seat's rest and `down` first, and keeps the engine's ring at rest while it
 * holds the keys (`seated`): an Enter read with other keys presses it, and the Tab or Down
 * before it lands on `down`.
 * @param enter What Enter does: the action of the focused control.
 * @param keys One lowercase letter, digit or ASCII punctuation mark (`/`, `?`) each, as
 * `isBindable` in `keys.ts` says; any other is left out.
 * @param o `isFull`: the pane is seated `full` (`e.props.placement`). `isBand`: the site is a
 * row of the band above the prompt.
 */
export function ring(
  k: Els,
  enter: () => unknown,
  keys: readonly RingKey[] = [],
  o: { isFull?: boolean; isBand?: boolean } = {},
): JSX.Element {
  const bound = bindRing(k, enter, keys);
  const { Box, Button } = k;
  return (
    <Box width={0} height={0} overflow="hidden">
      {o.isBand
        ? [
            <Button key={SEAT.rest} plain label="enter" onPress={() => afterKeys(enter)} />,
            <Button key={SEAT.down} plain label="down" onPress={() => undefined} />,
          ]
        : null}
      {bound.map(({ key, press }) => (
        <Button key={keyAddress(key)} plain hotkey={key} label={key} onPress={press} />
      ))}
      {o.isFull
        ? [
            <Button key={SEAT.up} plain label="up" onPress={() => undefined} />,
            <Button key={SEAT.rest} plain autoFocus label="enter" onPress={enter} />,
            <Button key={SEAT.down} plain label="down" onPress={() => undefined} />,
          ]
        : null}
    </Box>
  );
}

/**
 * Keys alone, on buttons that draw nothing, for a site that keeps no focus of its own: a row
 * above the prompt, whose digits the engine presses from an empty prompt.
 * @param keys One lowercase letter, digit or ASCII punctuation mark (`/`, `?`) each, as
 * `isBindable` in `keys.ts` says.
 */
export function hotkeys(
  k: Els,
  keys: readonly { key: string; press: () => unknown }[],
): JSX.Element {
  const { Box, Button } = k;
  return (
    <Box width={0} height={0} overflow="hidden">
      {keys.map(({ key, press }) => (
        <Button key={keyAddress(key)} plain hotkey={key} label={key} onPress={press} />
      ))}
    </Box>
  );
}

/**
 * A button that draws nothing and carries a keybinding's action, so the key a person bound to
 * `action` in `keybindings.json` presses `press`. The engine presses only a mounted Button, so
 * draw it whenever the key should work, wherever the site draws nothing else.
 * @param action The action the key is bound to.
 */
export function actionKey(k: Els, action: string, press: () => unknown): JSX.Element {
  const { Box, Button } = k;
  return (
    <Box width={0} height={0} overflow="hidden">
      <Button key="kit-action" plain action={action} label="action" onPress={press} />
    </Box>
  );
}

/** Parts of one site under each other: painted lines, the ring, the hint for the keyboard. */
export function stack(k: Els, ...parts: (JSX.Element | null | undefined)[]): JSX.Element {
  const { Box } = k;
  return <Box flexDirection="column">{parts.filter(Boolean)}</Box>;
}

/**
 * One line saying how to move the keyboard between the prompt and the site that draws this,
 * for wherever the kit's keys live. A click on a pane or the band gives it the keyboard too,
 * so the line is itself somewhere to click.
 * @param held Whether the site holds the keyboard, as far as the mod knows. The engine says
 * when the ring moves in a site (`ui.focus`), when the person types in the prompt
 * (`prompt.edit`, `prompt.change`) and when a transcript row is pressed (`ui.press` on a
 * `Placed`), but not when Escape hands the keyboard back, so both ways stay on show and
 * `held` only lights one.
 * @param canLeave Whether Escape goes back to the prompt: true in the band, false in a pane
 * that Escape closes, which then says nothing while it holds the keyboard.
 */
export function keysHint(
  k: Els,
  held: boolean,
  canLeave = false,
  /** Cells the line is set in by, to stand under what the site draws. */
  indent = 0,
): JSX.Element | null {
  const { Box, Text } = k;
  if (held && !canLeave) return null;
  // The way that applies reads as an action: a bold label and its key on a keycap, the fill a
  // hovered row sits on. The other stays, dim, since the mod may be wrong about which applies.
  const way = (label: string, key: string, isLit: boolean) => (
    <Text key={key}>
      <Text bold={isLit || undefined} dimColor={!isLit || undefined}>
        {`${label} `}
      </Text>
      <Text
        backgroundColor={isLit ? HOVER_FILL : undefined}
        bold={isLit || undefined}
        dimColor={!isLit || undefined}
      >
        {isLit ? ` ${key} ` : key}
      </Text>
    </Text>
  );
  return (
    <Box columnGap={3} paddingLeft={indent}>
      {way("Keys here", "ctrl+x tab", !held)}
      {canLeave ? way("Back to prompt", "esc", held) : null}
    </Box>
  );
}

/** Cells the widest of `lines` takes: the region the float's `Client` is given, and its Box. */
const measuredWidth = (lines: readonly Line[]) =>
  Math.max(...lines.map((l) => cellWidth(l.spans.map((s) => s.text).join(""))));

/** The props of the float's Box: absolute, anchored above the prompt, flush with the right edge. */
const floatBox = (width: number, height: number): BoxProps => ({
  position: "absolute",
  anchor: "above",
  right: 0,
  width,
  height,
});

/**
 * A `BesidePrompt` cell: `cell` in the room beside the prompt and `float`, when given, floating
 * over the transcript just above the prompt from the right edge. Both are painted by the kit's
 * `Client` (`lines.client.tsx`), as the site takes no Button: a click comes back as a
 * `ui.message` whose `data` `clientHit` reads. An empty `cell` takes no column at all.
 * @param o `float`'s lines are its whole drawing; a sheet closes it on every side.
 */
export function besideCell(
  k: CellEls,
  { cell, float }: { cell: readonly Line[]; float?: readonly Line[] },
): JSX.Element {
  const { Box, Client } = k;
  // A Client's props are plain data, where a field left undefined (`line`'s `hit`) is refused.
  const plain = (lines: readonly Line[]): LinesProps =>
    JSON.parse(JSON.stringify({ lines } satisfies LinesProps)) as LinesProps;
  const floatEl =
    float && float.length > 0 ? (
      <Box {...floatBox(measuredWidth(float), float.length)}>
        <Client
          key="kit-float"
          module="./kit-lines.js"
          props={plain(float)}
          width={measuredWidth(float)}
          height={float.length}
        />
      </Box>
    ) : null;
  if (cell.length === 0 && floatEl) return floatEl;
  return (
    <Box flexDirection="column">
      <Client key="kit-cell" module="./kit-lines.js" props={plain(cell)} />
      {floatEl}
    </Box>
  );
}

/** The key of the Client a `ruler` is. */
const RULER = "kit-ruler";

/** Cells the engine keeps at the two ends of the prompt's rows, together. */
export const PROMPT_INDENT = 4;

/**
 * A ruler: it draws nothing, takes no row and posts the columns its site was given
 * (`ruler.client.tsx`), for a site whose event does not say them, as `PromptHint`'s. Stack it under
 * the engine's own drawing (`stack`): the engine refuses that drawing inside a Box with a width, as
 * this one is.
 * @param known The width last measured, as `measuredWidthOf` read it.
 * @param row One row to draw over it, as wide as the site. It is one row even in the frame before a
 * new width is measured: cut, never wrapped.
 */
export function ruler(k: CellEls, known: number | undefined, row?: JSX.Element): JSX.Element {
  const { Box, Client } = k;
  return (
    <Box key="kit-measured" flexDirection="column" width="100%">
      {row ? (
        <Box height={1} flexShrink={0} overflow="hidden">
          {row}
        </Box>
      ) : null}
      <Client
        key={RULER}
        module="./kit-ruler.js"
        props={{ known: known ?? 0 } satisfies RulerProps}
        width="100%"
        height={0}
      />
    </Box>
  );
}

/** The columns a `ruler` posted, from a `ui.message`; none for any other message. */
export function measuredWidthOf(e: { element: string; data: unknown }): number | undefined {
  if (e.element !== RULER || typeof e.data !== "object" || e.data === null) return undefined;
  const columns = (e.data as { columns?: unknown }).columns;
  return typeof columns === "number" && columns > 0 ? Math.floor(columns) : undefined;
}

/**
 * The columns the cells beside the prompt (`BesidePrompt`) take, from what a `ruler` in `PromptHint`
 * measured; 0 before it has.
 */
export const besideColumns = (columns: number | undefined, measured: number | undefined): number =>
  columns === undefined || measured === undefined
    ? 0
    : Math.max(0, columns - PROMPT_INDENT - measured);

/** The control a kit `Client` says was clicked, from a `ui.message`'s `data`; none for anything else. */
export function clientHit(data: unknown): string | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const hit = (data as { hit?: unknown }).hit;
  return typeof hit === "string" ? hit : undefined;
}
