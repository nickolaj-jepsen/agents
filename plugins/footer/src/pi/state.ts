import { hoverSetter } from "@agents/status/hover.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

/** What the row asks of pi's screen: render again, and what holds the keyboard. */
export type Renderer = { requestRender(): void; getFocusedComponent?(): unknown };

/** State shared by the row's modules; one instance per extension load. */
export type FooterState = {
  /** Set once at session_start; its getters read the live session. */
  ctx: ExtensionContext | undefined;
  /**
   * Whether the session draws pi's TUI. A headless one (`pi -p`, RPC) shows no footer, so it runs
   * no git call and mounts nothing.
   */
  live: boolean;
  tui: Renderer | undefined;
  /** Group of the clickable thing under the pointer. */
  hover: string | undefined;
  /** Moves the hover; it lapses on its own because pi never reports the pointer leaving. */
  setHover(group: string | undefined): void;
};

export const createState = (): FooterState => {
  const state: FooterState = {
    ctx: undefined,
    live: false,
    tui: undefined,
    hover: undefined,
    setHover: (group) => setHover(group),
  };
  const setHover = hoverSetter(state);
  return state;
};
