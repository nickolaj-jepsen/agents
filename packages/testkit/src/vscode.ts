/**
 * Scenarios for the Claude Code extension in VS Code, the sibling of `scenario.ts`: the same
 * fixtures (`setup`) and stubbed turns, played in VS Code instead of a terminal.
 *
 * A file `vscode.scenarios.ts` in an app's e2e folder default-exports `vscodeScenarios({...})`. Nothing
 * here is a regression test: there are no snapshots, and `turbo run e2e` does not read these files.
 */
import type { Turn } from "./harness.ts";
import type { Pattern } from "./screen.ts";
import type { Size, Target } from "./session.ts";
import type { SetupContext } from "./setup.ts";

export type VscodeStart = {
  /** Assistant turns the stub serves, in order. A session starts on the first prompt or command. */
  turns?: Turn[];
  /** The mods (`plugins/<name>`, their builds) to load; every built mod of the checkout when left out. */
  plugins?: string[];
  env?: Record<string, string>;
  /** Programs the session finds first on its PATH, by name: the script text of each. */
  bin?: Record<string, string>;
  /** Commands the session must not find at all, as a machine without them. */
  hide?: string[];
  /** MCP servers the session starts with, as a terminal scenario's `start.mcp`. */
  mcp?: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>;
  /** Merged over the config folder's settings.json, e.g. `pluginConfigs` for a mod's options. */
  settings?: Record<string, unknown>;
};

/** A VS Code window on the Claude panel, as a scenario's `run` step sees it. */
export interface VscodeSession {
  /** Scratch for this session. */
  readonly runDir: string;
  /** Runs `js` in the Claude webview's document and returns its value. */
  evalInView<T = unknown>(js: string): Promise<T>;
  /** The Claude panel's text. */
  text(): Promise<string>;
  wait(pattern: Pattern, o?: { gone?: boolean; timeout?: number }): Promise<void>;
  settle(quiet?: number, timeout?: number): Promise<void>;
  /** Clicks the visible element whose own text matches; returns what it clicked. */
  click(t: Target, clicks?: number): Promise<string>;
  hover(t: Target): Promise<void>;
  type(text: string): Promise<void>;
  press(keys: string | string[]): Promise<void>;
  resize(width: number, height: number): Promise<void>;
}

export type VscodeStep =
  /** Literal characters into the focused field, the message input when none is. */
  | { type: string }
  /** Named keys, in order: "Enter", "Escape", "Tab", "Down", "Ctrl+c". */
  | { press: string | string[] }
  /** Click the visible element whose own text matches; `{text, nth}` picks a later one. */
  | { click: Target }
  | { hover: Target }
  /** Block until the Claude panel shows the text (or, with `gone`, stops showing it). */
  | { wait: Pattern; gone?: boolean; timeout?: number }
  | { sleep: number }
  | { resize: Size }
  | { run: (s: VscodeSession) => Promise<void> };

export type VscodeScenario = {
  /** One line: what the screen is. */
  about?: string;
  /** Another scenario of this file to start from: its setup, start options and steps run first. */
  from?: string;
  /** Fill the folder VS Code opens. */
  setup?: (ctx: SetupContext) => void | Promise<void>;
  /** The stubbed turns and the mods to load. */
  start?: VscodeStart;
  /** The window size the steps run at; the default is cage's 1280x720. */
  size?: Size;
  steps?: VscodeStep[];
};

export type VscodeSet = {
  plugin: string;
  /** Tells this file's type from a terminal's `ScenarioSet`. */
  harness: "vscode";
  scenarios: Record<string, VscodeScenario>;
};

/** Identity, for the types. */
export const vscodeScenarios = (set: VscodeSet) => set;
