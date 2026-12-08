/** The folder a scenario's `setup` fills, shared by the terminal and VS Code drivers. */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { realHome } from "./fonts.ts";

/** What a scenario's `setup` gets to fill the folder the agent runs in. */
export type SetupContext = {
  /** The agent's working directory, empty and its own. */
  cwd: string;
  /** Scratch beside it. */
  runDir: string;
  /** Write `content` to `rel` under `cwd`, making folders. */
  write(rel: string, content: string): void;
  /** Run git in `cwd`. */
  git(...args: string[]): void;
  /** `git init` with an identity and one empty commit, so the agent sees a repository. */
  initRepo(): void;
};

/**
 * Git for a fixture, deaf to the person's own configuration: their global and system config can
 * hold hooks (a `post-checkout` that links `.agents/store` into their real notes), templates and
 * signing, none of which a fixture may run.
 */
export const FIXTURE_GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "e2e",
  GIT_AUTHOR_EMAIL: "e2e@example.invalid",
  GIT_COMMITTER_NAME: "e2e",
  GIT_COMMITTER_EMAIL: "e2e@example.invalid",
};

/**
 * Where a run's `$XDG_CONFIG_HOME` is: a folder of the run's own, so a session reads no
 * configuration of the person's (`~/.config/agents/open.json`), and a fixture can write its own.
 */
export const configHome = (runDir: string) => join(runDir, "config");

/**
 * Folders in the run's own folder for the tools a session the drivers start may write with, so a
 * fixture never makes one in the person's home: `wt` its worktrees, and `configHome` the
 * configuration the plugins read. `XDG_DATA_HOME` is left as it is, so the `notes` plugin's store
 * (`$XDG_DATA_HOME/agents/store`) is the person's own in a run that installs it.
 */
export const runEnv = (runDir: string) => ({
  WT_WORKTREE_ROOT: join(runDir, "worktrees"),
  XDG_CONFIG_HOME: configHome(runDir),
  // hunspell's personal word list: the person's own would accept words a scenario expects flagged.
  WORDLIST: join(runDir, "hunspell", "personal.dic"),
});

/**
 * The machine's own settings for the plugins: the footer's document (`CLAUDE_FOOTER_CONFIG`,
 * `CLAUDE_FOOTER_POLL_MS`), spellfix's hunspell and model, exa's key file. A shell that has them
 * set would put a profile badge or a key in a snapshot, which turbo's filtered environment hides.
 */
const MACHINE_CONFIG = /^(CLAUDE_FOOTER_|PI_SPELLFIX_|PI_EXA_)/;

/**
 * The names a session must not inherit from this process: its machine settings, but not one a
 * scenario sets itself in `start.env` (`explicit`), which must still reach it.
 */
export const machineConfigUnset = (
  explicit: Record<string, string> | undefined,
  parent: NodeJS.ProcessEnv = process.env,
) => Object.keys(parent).filter((name) => MACHINE_CONFIG.test(name) && !(name in (explicit ?? {})));

/** What a scenario writes in a `start.env` value for the run's own folder, which it cannot know. */
export const RUN_DIR = "{run}";

/**
 * A scenario's `start.env` for one run: `{run}` in a value is the run's folder, so a scenario can
 * keep what a plugin writes inside it (`XDG_DATA_HOME: "{run}/data"`).
 */
export const startEnv = (env: Record<string, string> | undefined, runDir: string) =>
  Object.fromEntries(
    Object.entries(env ?? {}).map(([name, value]) => [name, value.replaceAll(RUN_DIR, runDir)]),
  );

/** The `SetupContext` of a run: its folder for the agent and the scratch beside it. */
export function setupContext(runDir: string, cwd: string): SetupContext {
  const env = { ...process.env, HOME: realHome, ...FIXTURE_GIT_ENV, ...runEnv(runDir) };
  const git = (...args: string[]) =>
    void execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd,
      env,
      stdio: "ignore",
    });
  return {
    cwd,
    runDir,
    write(rel, content) {
      const file = join(cwd, rel);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    },
    git,
    initRepo() {
      git("init", "-q", "-b", "main");
      git(
        "-c",
        "user.name=e2e",
        "-c",
        "user.email=e2e@example.invalid",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "init",
      );
    },
  };
}
