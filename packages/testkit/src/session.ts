/**
 * What a scenario's steps play on: the running agent's session and the terminal under it, as
 * contracts the runner fulfils. Mouse targets are visible text; sizes are columns by rows.
 */
import type { Mask, Pattern, Region } from "./screen.ts";

export type { SetupContext } from "./setup.ts";

export type Size = readonly [cols: number, rows: number];

/** The size a screen's snapshot is committed at. */
export const SIZE: Size = [160, 45];
/**
 * The size every such screen is played at too, with no snapshot: its region must be on screen, its
 * rules and frame edges must hold (`narrow.ts`) and the `wait`s it ends on must still pass.
 */
export const NARROW: Size = [70, 24];
/** An extreme-text state is committed at the narrowest and the widest instead. */
export const EXTREME_SIZES: Size[] = [NARROW, [240, 60]];
export type Target = Pattern | { text: Pattern; nth?: number };

export type StepOptions = {
  /** `false` leaves the wait for the screen to be still to whatever comes next (a `wait` step). */
  settle?: boolean;
};

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type Color = "default" | number | string;

export type Cell = {
  /** The grapheme; " " when blank, "" for the second column of a wide character. */
  char: string;
  fg: Color;
  bg: Color;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  inverse: boolean;
  strike: boolean;
  invisible: boolean;
  blink: boolean;
  underline_style: string;
};
export type Grid = Cell[][];

/** How a screenshot or recording is drawn: the scale of the image and its canvas colour. */
export type ImageOptions = { zoom?: number; background?: string };
export type RecordOptions = ImageOptions & { fps?: number; idleTimeLimit?: number };

export interface Term {
  size(): Promise<{ cols: number; rows: number }>;
  /** The visible screen, one string per row, trailing blanks trimmed by the engine. */
  text(): Promise<string>;
  grid(): Promise<Grid>;
  type(text: string): Promise<void>;
  /** Raw bytes to the program, no key translation. */
  write(data: string): Promise<void>;
  press(...keys: string[]): Promise<void>;
  click(x: number, y: number, clicks?: number): Promise<void>;
  move(x: number, y: number): Promise<void>;
  resize(cols: number, rows: number): Promise<void>;
  /** A full-colour PNG of the whole terminal. */
  screenshot(path: string, opts?: ImageOptions): Promise<void>;
  /** Records the terminal to a video (the extension picks the format: `.mp4`) until `stopRecording`. */
  startRecording(path: string, opts?: RecordOptions): Promise<void>;
  stopRecording(): Promise<void>;
  close(): Promise<void>;
}

/** A running agent, as a scenario's `run` step and its helpers see it. */
export interface Session {
  /** The terminal the agent runs in; a `relaunch` gives it a new one. */
  term: Term;
  /** Scratch for this session: the agent's logs and session files. */
  readonly runDir: string;
  /** The folder the agent runs in; a scenario's setup fills it. */
  readonly cwd: string;
  readonly harness: "claude" | "pi";
  /** Masks applied to what `settle` compares and a snapshot shows. */
  masks: Mask[];
  /** In a demo being recorded: where its poster goes, which the `poster` step takes. */
  poster?: { path: string; opts: ImageOptions };
  /**
   * Ends the agent and starts it again in the same folder, run and size, with `args` after its
   * own.
   */
  relaunch(args: string[]): Promise<void>;
  text(): Promise<string>;
  size(): Promise<{ cols: number; rows: number }>;
  /** Waits until the screen stops changing, or gives up quietly after `max`. */
  settle(quiet?: number, max?: number): Promise<void>;
  wait(pat: Pattern, o?: { timeout?: number; gone?: boolean }): Promise<void>;
  type(text: string, o?: StepOptions): Promise<void>;
  paste(text: string, o?: StepOptions): Promise<void>;
  press(keys: string[], o?: StepOptions): Promise<void>;
  click(t: Target, clicks?: number, o?: StepOptions): Promise<void>;
  hover(t: Target, o?: StepOptions): Promise<void>;
  resize(cols: number, rows: number): Promise<void>;
  waitHintsGone(timeout?: number): Promise<void>;
  /** The full-colour PNG of the whole terminal, written to `path`, which it returns. */
  png(path: string, opts?: ImageOptions): Promise<string>;
  record(path: string, opts?: RecordOptions): Promise<void>;
  /** The cells of `region`, or a failure naming `title` when it is not on screen. */
  cells(title: string, region: Region): Promise<Grid>;
  snapshot(title: string, region: Region, masks?: Mask[]): Promise<string>;
  close(): Promise<void>;
}
