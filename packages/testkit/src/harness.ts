/** What a scenario says about the agent it starts: which one, how, and the turns its model replays. */
import type { Pattern } from "./screen.ts";

export type HarnessName = "claude" | "pi";

/** One canned assistant turn for the replay provider and the model stub (the runner's). */
export type Turn = {
  /**
   * Claude's stub only: serve this turn to the request whose system prompt or messages contain the
   * text (a side call, not the main loop's next turn), each once, in order.
   */
  match?: string;
  text?: string;
  thinking?: string;
  toolCall?: { name: string; arguments: unknown };
  error?: string;
  /**
   * What the reply reports it used (Claude's stub reads only `cacheWrite`), so a plugin that reads
   * cost, cache or context is checked against a known figure instead of an empty one.
   */
  usage?: {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    /** What the reply would be priced at, in dollars. */
    cost?: number;
  };
  /** pi's replay provider only: hold the stream open this long, giving the reply a measured speed. */
  delayMs?: number;
};

export type StartOptions = {
  /** Programs the agent finds first on its PATH, by name: the script text of each. */
  bin?: Record<string, string>;
  /** Programs the session must not find, though they are on this machine's PATH. */
  hide?: string[];
  /**
   * A hermetic pi only: leave `fd` and `rg` where the session finds them. It is otherwise kept from
   * both, so it starts with the same two warnings on every machine; a recording runs where both are
   * pinned (`nix run .#media`), and sets this so its pictures open without them.
   */
  searchTools?: boolean;
  /**
   * A config folder of its own instead of the person's, so nothing of them shows: what the site
   * media are made on. Needs `turns`; Claude runs plain `claude` with every mod of this checkout,
   * pi loads only `plugins`. Both load the builds (`plugins/<name>/dist`).
   */
  hermetic?: boolean;
  /**
   * With `hermetic`: the plugins (`plugins/<name>`, their `dist/`) to load and nothing else; Claude loads every
   * built mod of the checkout when this is left out.
   */
  plugins?: string[];
  /**
   * With a hermetic Claude: the fixture folder is trusted before the session starts, for a flag
   * that refuses an untrusted one rather than asking (`--worktree`). Otherwise the driver answers
   * the trust dialog, as a person would.
   */
  trusted?: boolean;
  /**
   * MCP servers by name, and no others. Claude gets them as its config; a hermetic pi gets them
   * in its `mcp.json`, for a plugin that reads it. The name is what plugins see in tool names:
   * `linear` is what linear-issue looks for.
   */
  mcp?: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>;
  args?: string[];
  /** `{run}` in a value is the run's own folder (`startEnv`): `XDG_DATA_HOME: "{run}/data"`. */
  env?: Record<string, string>;
  /** Assistant turns to replay, in order, instead of a real model. */
  turns?: Turn[];
  /**
   * What says the agent took input, when pi's own footer is not there to say it: a plugin that
   * replaces the footer removes the context meter `pi.ready` looks for.
   */
  ready?: Pattern;
};
