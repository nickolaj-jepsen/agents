/**
 * The pi catalogue's stories: the kit's own, one per component per state, as data (`registry.ts`).
 */
import { hasScrollStory, hasTerminalStory } from "@agents/kit-core/stories.ts";
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  Key,
  matchesKey,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import {
  choiceKey,
  choiceOf,
  choiceReduce,
  type ChoiceIntent,
  type ChoiceListState,
} from "@agents/kit-card/contract.ts";
import { liveChoices, liveStart } from "@agents/kit-card/stories.ts";
import { choiceList } from "@agents/kit-card/terminal.ts";
import { paintLines } from "@agents/kit-core/paint/pi.ts";
import { kitStories } from "../registry.ts";

export type Env = { columns: number; rows: number };

/** What a story draws and, for some, how it reacts. */
export type Live = {
  /** Lines for `width` cells. */
  render(theme: Theme, width: number, env: Env): string[];
  input?(data: string): boolean;
  /** Coordinates are the body's own. */
  mouse?(event: TuiMouseEvent): TuiMouseEventResult | undefined;
};

export type Story = {
  /** `<component>/<state>`: the id in `/kit`, the scenario name and the catalogue's heading. */
  component: string;
  state: string;
  about: string;
  /** What was passed to the component, shown as the caption. */
  settings?: string;
  /** Snapshot at four sizes, for the state with the most text. */
  extreme?: boolean;
  /** The stage's width class. */
  width: "reading" | "dialog";
  make(): Live;
};

export const storyId = (s: Pick<Story, "component" | "state">) => `${s.component}/${s.state}`;

const pure = (render: Live["render"]): Live => ({ render });

// A story whose body the engine scrolls is Claude's alone: pi cuts a window of its own instead.
export const stories: Story[] = kitStories
  .filter((s) => hasTerminalStory(s) && !hasScrollStory(s))
  .map((s): Story => ({
    component: s.component,
    state: s.state,
    about: s.about,
    settings: s.settings,
    extreme: s.extreme,
    width: s.width ?? "reading",
    make: () =>
      s.isLive
        ? choiceLive()
        : pure((theme, width) => paintLines(theme, s.lines(width), width).lines),
  }));

/** The live choice story: arrows move the focus, space, enter, a letter or a click pick. */
function choiceLive(): Live {
  let state: ChoiceListState = liveStart();
  let hits: (string | undefined)[] = [];
  /** The control under the pointer. pi reports no leave, so it stays until the pointer moves on. */
  let hover: string | undefined;
  const send = (intent: ChoiceIntent | undefined) => {
    if (!intent) return false;
    state = choiceReduce(state, intent, liveChoices);
    return true;
  };
  return {
    render: (theme, width) => {
      const lines = choiceList({ ...liveChoices, ...state, hover: choiceOf(hover) }, width);
      const painted = paintLines(theme, lines, width);
      hits = painted.hits;
      return painted.lines;
    },
    input: (data) => {
      if (matchesKey(data, Key.down)) return send({ do: "move", by: 1 });
      if (matchesKey(data, Key.up)) return send({ do: "move", by: -1 });
      if (matchesKey(data, Key.space) || matchesKey(data, Key.enter)) return send({ do: "pick" });
      return send(choiceKey(liveChoices.items, data));
    },
    mouse: (event) => {
      const hit = hits[event.y];
      if (event.type === "move") {
        const was = hover;
        hover = hit;
        return { handled: true, render: was !== hover };
      }
      const index = choiceOf(hit);
      if (event.type !== "click" || event.button !== "left" || index < 0) return undefined;
      send({ do: "pick", index });
      return { handled: true, render: true };
    },
  };
}
