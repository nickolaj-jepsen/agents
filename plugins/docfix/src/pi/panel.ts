/**
 * The /docfix sidebar in pi: the shared screen (`../lib/screen.ts`) in the kit's sidebar
 * (`@agents/kit-core/paint/pi-host.ts`). This carries the main action out: the dismissed ones are dismissed here, and
 * the applied ones go to the caller, which drafts the prompt.
 */
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { Sidebar, sidebarFrame, type SidebarScreen } from "@agents/kit-core/paint/pi-host.ts";
import { openQueue, type Suggestion } from "@agents/docfix/docfix.ts";
import {
  decided,
  drawScreen,
  keyIntent,
  reduce,
  startState,
  zoneAt,
  type Effect,
  type Intent,
  type ScreenOptions,
  type ScreenState,
  type Zones,
  WHEEL_ROWS,
} from "../lib/screen.ts";

export type PanelDeps = {
  /** Dismisses what the main action carries out. */
  dismiss(picked: Suggestion[]): Promise<void>;
};

/** What the sidebar closed with: the suggestions to draft a prompt for, or nothing. */
export type PanelResult = { applied: Suggestion[] } | undefined;

const frame = sidebarFrame();

export const sidebarOptions = frame.options;

const screen: SidebarScreen<ScreenState, Intent, Effect, Zones, "list" | "detail", ScreenOptions> =
  {
    draw: drawScreen,
    reduce,
    keyIntent,
    zoneAt,
    wheelRows: WHEEL_ROWS,
  };

export class DocsPanel extends Sidebar<
  ScreenState,
  Intent,
  Effect,
  Zones,
  "list" | "detail",
  ScreenOptions
> {
  private busy = false;

  constructor(
    tui: TUI,
    theme: Theme,
    private readonly deps: PanelDeps,
    initial: Suggestion[],
    private readonly done: (result: PanelResult) => void,
  ) {
    super(
      tui,
      theme,
      frame,
      screen,
      (room) => ({ ...room, now: Date.now(), wholeDoc: true }),
      startState(openQueue(initial), initial.filter((s) => s.status === "dismissed").length),
      () => done(undefined),
    );
  }

  protected override isBusy() {
    return this.busy;
  }

  protected carryOut(effect: Effect) {
    if (effect === "close") this.done(undefined);
    else if (effect === "submit") this.submit();
  }

  /** Dismisses the dismissed ones, then closes with the applied ones; a failure stays open. */
  private submit() {
    const { applied, dismissed } = decided(this.state);
    if (dismissed.length === 0) return this.done({ applied });
    this.busy = true;
    void this.deps.dismiss(dismissed).then(
      () => this.done({ applied }),
      (error) => {
        this.busy = false;
        const why = error instanceof Error ? error.message : String(error);
        this.state = { ...this.state, notice: `Dismiss failed: ${why}` };
        this.tui.requestRender();
      },
    );
  }
}
