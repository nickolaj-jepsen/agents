/**
 * The kit's lines as a `Client` surface module, for a site whose tree takes no Button and no
 * `hover`: a `BesidePrompt` cell and what floats from it. It paints with Box and Text alone and
 * reads the pointer itself, so a control there is still pressed as a Button would be: a click
 * posts `{ hit }` to the hooks module (`ui.message`), and the pointer over a control puts it on
 * the soft fill, the kit's hover on Claude Code. The build bundles it to `dist/kit-lines.js`
 * (`besideCell` names it there).
 */
import type { ClientModule, ClientPointerEvent } from "claude-code";
import { cellWidth, type Line, type Span } from "../lines.ts";
import { COLOR, HOVER_FILL, isDim } from "./claude.tsx";

/** What a hooks module hands the module: the lines to paint. */
export type LinesProps = { lines: readonly Line[] };

/** The control under the pointer, and the one a button went down on. */
type State = { hover?: string; down?: string };

/** The control at cell `x` of row `l`: the row's own, or the span's there. */
export function hitAt(l: Line | undefined, x: number): string | undefined {
  if (!l || x < 0) return undefined;
  if (l.hit !== undefined) return l.hit;
  let at = 0;
  for (const s of l.spans) {
    const w = cellWidth(s.text);
    if (x < at + w) return s.hit;
    at += w;
  }
  return undefined;
}

/**
 * The state after a pointer event over `lines`, and the control it presses: a left button let
 * go over the control it went down on. Only a move shows hover: a click with no move before it
 * (a terminal may send none) brings no `enter`, so no `leave` would clear it.
 */
export function pointerStep(
  lines: readonly Line[],
  s: State,
  ev: Pick<ClientPointerEvent, "type" | "x" | "y" | "button">,
): { state: State; press?: string } {
  const hit = hitAt(lines[ev.y], ev.x);
  if (ev.type === "leave") return { state: { down: s.down } };
  if (ev.type === "down")
    return { state: { hover: s.hover, down: ev.button === "left" ? hit : undefined } };
  if (ev.type === "up") {
    const press = ev.button === "left" && hit !== undefined && hit === s.down ? hit : undefined;
    return { state: { hover: s.hover }, press };
  }
  return { state: { hover: hit, down: s.down } };
}

const LinesClient: ClientModule<LinesProps, State> = (props, surface) => {
  const { Box, Text } = surface.elements;
  const lines = props.lines;
  const state = surface.state ?? {};
  surface.onPointer((ev) => {
    const was = surface.state ?? {};
    const { state: next, press } = pointerStep(lines, was, ev);
    if (press !== undefined) surface.post({ hit: press });
    if (next.hover !== was.hover || next.down !== was.down) surface.setState(next);
  });
  const run = (s: Span, key: string) => {
    const isHovered = s.hit !== undefined && s.hit === state.hover;
    return (
      <Text
        key={key}
        color={s.role ? COLOR[s.role] : undefined}
        dimColor={(isDim(s.role) && !isHovered) || undefined}
        backgroundColor={isHovered ? HOVER_FILL : undefined}
        bold={s.bold || undefined}
        italic={s.italic || undefined}
        underline={s.underline || undefined}
        inverse={s.inverse || undefined}
      >
        {s.text}
      </Text>
    );
  };
  return (
    <Box flexDirection="column">
      {lines.map((l, r) => (
        // An empty Text takes no row: a blank line holds a space so it keeps its place.
        <Text key={`row${r}`} wrap="truncate">
          {l.spans.length
            ? l.spans.map((s, i) => run(l.hit ? { ...s, hit: l.hit } : s, `${r}-${i}`))
            : " "}
        </Text>
      ))}
    </Box>
  );
};

export default LinesClient;
