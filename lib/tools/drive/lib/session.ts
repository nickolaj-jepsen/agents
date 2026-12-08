/**
 * A running agent and the verbs a scenario, a test or the CLI drives it with.
 * Mouse targets are visible text; sizes are columns by rows.
 */
import { options } from "./options.ts";
import { accessSync, constants, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { harnesses, type HarnessName, type StartOptions } from "./harness.ts";
import {
  applyMasks,
  builtinMasks,
  crop,
  findText,
  gridLines,
  matches,
  serialize,
  type Mask,
  type Pattern,
  type Region,
} from "./screen.ts";
import { setupContext, type SetupContext } from "./setup.ts";
import { startStub, stopStub } from "./stub.ts";
import {
  DaemonTerm,
  LibTerm,
  sleep,
  type Grid,
  type ImageOptions,
  type LaunchSpec,
  type RecordOptions,
  type Term,
} from "./term.ts";

export type { SetupContext };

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
/** What `sweep` photographs: the sizes a screen has to hold at. */
export const SWEEP_SIZES: Size[] = [NARROW, [112, 32], SIZE, [240, 60]];

/**
 * The in-process sessions still open. An interrupted run closes them on its way out, so no agent
 * is left running in a test folder; a parked `goto` session is the daemon's and is not tracked.
 */
const live = new Set<Session>();
let hooked = false;
function track(session: Session) {
  live.add(session);
  if (hooked) return;
  hooked = true;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.once(signal, () => {
      void Promise.allSettled([...live].map((s) => s.close())).finally(() => process.exit(130));
    });
}

/**
 * Where a run's folder is made: `/tmp`, not `$TMPDIR`, so its path is as long whoever starts the
 * run (an agent's session sets a `$TMPDIR` of its own), and a path a screen wraps wraps at the same
 * place. `--tmp` names another; without a writable `/tmp`, the temp dir. Resolved, as the agents
 * show it (`/private/tmp` on macOS).
 */
function runBase(): string {
  if (options.tmp) return realpathSync(options.tmp);
  try {
    accessSync("/tmp", constants.W_OK);
    return realpathSync("/tmp");
  } catch {
    return realpathSync(tmpdir());
  }
}

/** How the screen is judged still: it must hold for `quiet` ms, looked at every `poll` ms. */
export const SETTLE = { quiet: 500, poll: 50 };

export type Target = Pattern | { text: Pattern; nth?: number };

const target = (t: Target) =>
  typeof t === "object" && !(t instanceof RegExp) ? t : { text: t, nth: 0 };

/** What Claude Code shows when its fullscreen renderer did not finish starting the last time. */
const HICCUP = /fullscreen[^\n]*(did not|didn.t)[^\n]*finish|classic renderer/i;

/** How many sessions were started. */
export const startStats = { starts: 0 };

export type StepOptions = {
  /** `false` leaves the wait for the screen to be still to whatever comes next (a `wait` step). */
  settle?: boolean;
};

export type OpenOptions = {
  harness: HarnessName;
  start?: StartOptions;
  setup?: ((ctx: SetupContext) => void | Promise<void>)[];
  size: Size;
  backend: "lib" | "daemon";
  /** Session name for the engine; unique per live session. */
  name: string;
  /** Reuse a run dir instead of making one (the CLI's, which outlives the invocation). */
  runDir?: string;
  /** The given `runDir` is still this process's: its stub and agent end with it, even killed. */
  owned?: boolean;
  /** The name of the folder the agent runs in, which shows in its header: default `cwd`. */
  project?: string;
  /**
   * A folder to put first on a daemon's PATH: where the recording it encodes finds its `ffmpeg`.
   * That is the daemon's environment, not this process's, so a screenshot or another session
   * beside it is unaffected.
   */
  path?: string;
};

/** How a session's agent was started, so that `relaunch` can start it again the same way. */
type Launch = { spec: LaunchSpec; name: string; backend: OpenOptions["backend"]; path?: string };

/** Starts the agent of `launch` in a terminal of its own. */
const launchTerm = (launch: Launch): Promise<Term> =>
  launch.backend === "lib"
    ? LibTerm.launch(launch.spec, launch.name)
    : DaemonTerm.launch(launch.spec, launch.name, launch.path);

export class Session {
  /** The terminal the agent runs in; a `relaunch` gives it a new one. */
  term: Term;
  /** How the agent was started, for `relaunch`. */
  private launch?: Launch;
  /** Started on the main screen (`CLAUDE_CODE_NO_FLICKER=0`): a relaunch waits for it too. */
  private isClassic = false;
  readonly runDir: string;
  readonly cwd: string;
  readonly harness: HarnessName;
  private ownsRun: boolean;
  /** The masks of the scenario being played: `settle` ignores a change inside what they hide. */
  masks: Mask[] = [];
  /** Where a demo's `poster` step writes its picture. */
  poster?: { path: string; opts: ImageOptions };

  /** What says the agent took input, when the scenario names it instead of the harness. */
  private readonly ready: Pattern | undefined;

  constructor(
    term: Term,
    harness: HarnessName,
    runDir: string,
    ownsRun: boolean,
    project = "cwd",
    ready?: Pattern,
  ) {
    this.term = term;
    this.harness = harness;
    this.runDir = runDir;
    this.cwd = join(runDir, project);
    this.ownsRun = ownsRun;
    this.ready = ready;
  }

  /**
   * Starts the agent and waits for its prompt. A start that fails is the only one it gets: Claude
   * Code now and then comes up in its classic renderer ("fullscreen didn't finish starting last
   * time"), and that is a failure carrying what it printed, not a start to make again.
   */
  static async open(o: OpenOptions): Promise<Session> {
    startStats.starts++;
    const ownsRun = !o.runDir;
    const runDir = o.runDir ?? mkdtempSync(join(runBase(), "e2e-"));
    const cwd = join(runDir, o.project ?? "cwd");
    mkdirSync(cwd, { recursive: true });
    const ctx = setupContext(runDir, cwd);
    for (const setup of o.setup ?? []) await setup(ctx);

    let start = o.start ?? {};
    if (o.harness === "claude" && start.turns) {
      // Claude's model is the stub: this session only, and only for the replayed turns.
      // A run of this process's ends with it: a killed test can't stop a daemon's agent itself.
      const port = await startStub(
        runDir,
        start.turns,
        o.backend === "lib" || ownsRun || o.owned ? { pid: process.pid, endsRun: true } : undefined,
      );
      start = {
        ...start,
        env: {
          ...start.env,
          ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        },
      };
    }
    const harness = harnesses[o.harness];
    const spec = harness.launch({ runDir, cwd }, start, {
      cols: o.size[0],
      rows: o.size[1],
    });
    const launch: Launch = { spec, name: o.name, backend: o.backend, path: o.path };
    let term: Term;
    try {
      term = await launchTerm(launch);
    } catch (err) {
      stopStub(runDir);
      throw err;
    }
    const session = new Session(term, o.harness, runDir, ownsRun, o.project, spec.ready);
    session.launch = launch;
    session.isClassic = start.env?.CLAUDE_CODE_NO_FLICKER === "0";
    if (o.backend === "lib") track(session);
    try {
      // `CLAUDE_CODE_NO_FLICKER: "0"` in `start.env` asks for the main screen: not a failed start.
      await session.waitReady(45_000, session.isClassic);
    } catch (err) {
      await session.close();
      throw err;
    }
    return session;
  }

  /** A live CLI session from an earlier invocation. */
  static attach(name: string, harness: HarnessName, runDir: string): Session {
    return new Session(DaemonTerm.attach(name), harness, runDir, false);
  }

  private async waitReady(timeout = 45_000, isClassic = false) {
    const h = harnesses[this.harness];
    const start = Date.now();
    let text = "";
    while (Date.now() - start < timeout) {
      text = await this.term.text().catch(() => "");
      if (this.harness === "claude" && !isClassic && HICCUP.test(text))
        throw new Error(`claude started in its classic renderer; screen:\n${text}`);
      if (h.failed?.(text)) throw new Error(`${this.harness} failed to start; screen:\n${text}`);
      const keys = h.dialog(text);
      if (keys) {
        await this.term.press(...keys);
        await sleep(1000);
      } else if (this.ready === undefined ? h.ready(text) : matches(text, this.ready)) {
        // Fullscreen keeps the prompt at the bottom; the classic renderer prints it under the banner.
        // The last such row: a resumed conversation shows its own prompts above it the same way.
        const rows = text.split("\n");
        const at = rows.map((r) => r.startsWith("❯")).lastIndexOf(true);
        if (
          this.harness === "claude" &&
          !isClassic &&
          at >= 0 &&
          at < (await this.term.size()).rows / 2
        )
          throw new Error(`claude started in its classic renderer; screen:\n${text}`);
        await this.settle();
        return;
      }
      await sleep(200);
    }
    throw new Error(
      `${this.harness} did not reach its prompt after ${timeout / 1000}s; screen:\n${text}`,
    );
  }

  /**
   * Ends the agent and starts it again in the same folder, run and size, with `args` after its
   * own: how a scenario quits Claude and comes back with `--continue`. The replayed model goes on
   * from the turn it had reached.
   */
  async relaunch(args: string[]) {
    if (!this.launch) throw new Error("relaunch: this session was not started here");
    const { cols, rows } = await this.term.size();
    await this.term.close();
    const spec = { ...this.launch.spec, args: [...this.launch.spec.args, ...args], cols, rows };
    this.term = await launchTerm({ ...this.launch, spec });
    await this.waitReady(45_000, this.isClassic);
  }

  // ---- reading

  text = () => this.term.text();
  size = () => this.term.size();

  /** The screen as `settle` compares it: the raw text, or with the scenario's masks applied. */
  private async still(): Promise<string> {
    if (this.masks.length === 0) return this.term.text();
    return gridLines(applyMasks(await this.term.grid(), this.masks)).join("\n");
  }

  /**
   * Waits until the screen stops changing, or gives up quietly after `max`: a spinner never
   * settles. Text the scenario's masks hide does not count as a change (a masked spinner is still).
   */
  async settle(quiet = SETTLE.quiet, max = 8000) {
    const start = Date.now();
    let last = await this.still();
    let since = Date.now();
    while (Date.now() - since < quiet && Date.now() - start < max) {
      await sleep(SETTLE.poll);
      const now = await this.still();
      if (now !== last) {
        last = now;
        since = Date.now();
      }
    }
  }

  async wait(pat: Pattern, o: { timeout?: number; gone?: boolean } = {}) {
    const timeout = o.timeout ?? 15_000;
    const start = Date.now();
    let text = "";
    while (Date.now() - start < timeout) {
      text = await this.term.text();
      if (matches(text, pat) !== !!o.gone) return;
      await sleep(SETTLE.poll);
    }
    throw new Error(
      `${o.gone ? "still showing" : "never showed"} ${String(pat)} after ${timeout / 1000}s; screen:\n${text}`,
    );
  }

  // ---- driving

  /** Literal text. A newline is a raw `\n`, which most prompts take as a line break; use `paste` for a block. */
  async type(text: string, o: StepOptions = {}) {
    await this.term.type(text);
    if (o.settle !== false) await this.settle(250, 3000);
  }

  /** Text as one bracketed paste, so line breaks stay in the draft. */
  async paste(text: string, o: StepOptions = {}) {
    await this.term.write(`\x1b[200~${text}\x1b[201~`);
    if (o.settle !== false) await this.settle(250, 3000);
  }

  /** Named keys: `Enter`, `Escape`, `Tab`, `Down`, `Ctrl+c`, `Alt+a`. */
  async press(keys: string[], o: StepOptions = {}) {
    for (const key of keys) {
      await this.term.press(key);
      // Escape and the next byte within a few milliseconds read as alt+<key>.
      if (key === "Escape") await sleep(300);
    }
    if (o.settle !== false) await this.settle(300, 4000);
  }

  /** Where the target is, waiting up to `timeout` for it to be drawn: a step can outrun the screen. */
  private async locate(t: Target, timeout = 5000) {
    const { text, nth } = target(t);
    const start = Date.now();
    for (;;) {
      const grid = await this.term.grid();
      const hit = findText(grid, text, true)[nth ?? 0];
      if (hit) return { x: hit.x + Math.floor(hit.w / 2), y: hit.y };
      if (Date.now() - start >= timeout)
        throw new Error(
          `no visible ${String(text)}${nth ? ` #${nth}` : ""} after ${timeout / 1000}s; screen:\n${gridLines(grid).join("\n")}`,
        );
      await sleep(SETTLE.poll * 2);
    }
  }

  async click(t: Target, clicks = 1, o: StepOptions = {}) {
    const { x, y } = await this.locate(t);
    await this.term.click(x, y, clicks);
    if (o.settle !== false) await this.settle(300, 4000);
  }

  async hover(t: Target, o: StepOptions = {}) {
    const { x, y } = await this.locate(t);
    await this.term.move(x, y);
    if (o.settle !== false) await this.settle(300, 4000);
  }

  async resize(cols: number, rows: number) {
    await this.term.resize(cols, rows);
    await sleep(300);
    await this.settle(500, 6000);
  }

  /**
   * Claude shows `◐ medium · /effort` under the prompt for about nine seconds after it starts,
   * which at a narrow size pushes the whole inline layout up a row. A snapshot is of the layout
   * without it, so it waits the label out. Quiet when it never shows.
   */
  async waitHintsGone(timeout = 20_000) {
    if (this.harness !== "claude") return;
    await this.wait(/\/effort/, { gone: true, timeout }).catch(() => undefined);
  }

  /** The full-colour PNG of the whole terminal. */
  async png(path: string, opts?: ImageOptions) {
    mkdirSync(dirname(path), { recursive: true });
    await this.term.screenshot(path, opts);
    return path;
  }

  /** Records the terminal into `path` (an `.mp4`) until `stopRecording`. */
  async record(path: string, opts?: RecordOptions) {
    mkdirSync(dirname(path), { recursive: true });
    await this.term.startRecording(path, opts);
  }

  stopRecording = () => this.term.stopRecording();

  // ---- snapshots

  /** The region's cells as they are, unmasked. Throws when the region isn't on screen. */
  async cells(title: string, region: Region): Promise<Grid> {
    const grid = await this.term.grid();
    const rect = region(grid);
    if (!rect)
      throw new Error(
        `${title}: the snapshot region is not on screen:\n${gridLines(grid).join("\n")}`,
      );
    return crop(grid, rect);
  }

  /** The region's cells, masked, as snapshot text. Throws when the region isn't on screen. */
  async snapshot(title: string, region: Region, masks: Mask[] = []): Promise<string> {
    const grid = await this.term.grid();
    const rect = region(grid);
    if (!rect)
      throw new Error(
        `${title}: the snapshot region is not on screen:\n${gridLines(grid).join("\n")}`,
      );
    const masked = applyMasks(crop(grid, rect), [...builtinMasks([this.runDir]), ...masks]);
    return serialize(`${title} @${rect.x},${rect.y}`, masked);
  }

  async close() {
    live.delete(this);
    await this.term.close();
    stopStub(this.runDir);
    if (this.ownsRun && !options.keep) rmSync(this.runDir, { recursive: true, force: true });
  }
}
