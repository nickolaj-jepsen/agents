/**
 * The /notes sidebar in pi: the shared screen (`../lib/screen.ts`) in the kit's sidebar
 * (`@agents/kit-core/paint/pi-host.ts`). This carries out what the reducer asks: reading a note and handing one off.
 */
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { Sidebar, sidebarFrame, type SidebarScreen } from "@agents/kit-core/paint/pi-host.ts";
import type { Body, Handing } from "@agents/notes/gather.ts";
import type { Way } from "@agents/notes/hand.ts";
import {
  drawScreen,
  keyIntent,
  reduce,
  zoneAt,
  WHEEL_ROWS,
  type Effect,
  type Intent,
  type ScreenOptions,
  type ScreenState,
  type Zones,
} from "../lib/screen.ts";
import type { Note } from "@agents/notes/shelf.ts";

export type PanelDeps = {
  read(note: Note): Promise<Body>;
  hand(note: Note, way: Way): Promise<Handing>;
  /** Tells the person a note went to an app. */
  opened(note: Note, app: string): void;
};

const frame = sidebarFrame();

export const sidebarOptions = frame.options;

const screen: SidebarScreen<ScreenState, Intent, Effect, Zones, "list" | "reader", ScreenOptions> =
  {
    draw: drawScreen,
    reduce,
    keyIntent,
    zoneAt,
    wheelRows: WHEEL_ROWS,
  };

export class NotesPanel extends Sidebar<
  ScreenState,
  Intent,
  Effect,
  Zones,
  "list" | "reader",
  ScreenOptions
> {
  /** A hand-off is under way: a second press while it starts is dropped. */
  private isHanding = false;

  constructor(
    tui: TUI,
    theme: Theme,
    private readonly deps: PanelDeps,
    state: ScreenState,
    done: () => void,
  ) {
    super(tui, theme, frame, screen, (room) => ({ ...room, now: Date.now() }), state, done);
  }

  protected carryOut(effect: Effect) {
    if (effect.do === "close") return this.close();
    if (effect.do === "read") {
      const { note } = effect;
      void this.deps.read(note).then((body) => this.act({ do: "loaded", id: note.id, body }));
      return;
    }
    if (this.isHanding) return;
    this.isHanding = true;
    const { note, way } = effect;
    void this.deps
      .hand(note, way)
      .then((handed) => {
        if ("problem" in handed) this.act({ do: "say", text: handed.problem });
        else this.deps.opened(note, handed.app);
      })
      .finally(() => {
        this.isHanding = false;
      });
  }
}
