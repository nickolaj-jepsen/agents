/** The folder a scenario's `setup` fills, the same in the terminal and in VS Code. */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

/** The person's own home: what a fixture's git and the runner's caches are kept apart from. */
export const realHome = process.env.DRIVE_TEST_REAL_HOME ?? homedir();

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
 * Folders in the run's own folder for the tools a session the runner starts may write with, so a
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

/** What a scenario writes in a `start.env` value for the run's own folder, which it cannot know. */
export const RUN_DIR = "{run}";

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
