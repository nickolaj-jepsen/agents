/**
 * The checkouts the row's scenarios run in. A fixture of its own, with git deaf to the person's
 * configuration (`FIXTURE_GIT_ENV` in the driver), so no scenario touches a real repository, hook
 * or notes store.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configHome, RUN_DIR } from "@agents/testkit/setup.ts";
import type { SetupContext } from "@agents/testkit/session.ts";

/** A branch whose name says what the session is doing, in a repository that is not pushed. */
export const BRANCH = "feature/frame-extract";

/** A clean repository on its own branch: the branch, and no dirty mark beside it. */
export const checkout = (ctx: SetupContext, branch = BRANCH) => {
  ctx.write("README.md", "# orders-api\n");
  ctx.initRepo();
  ctx.git("checkout", "-q", "-b", branch);
  ctx.git("add", "README.md");
  ctx.git(
    "-c",
    "user.name=Alex Example",
    "-c",
    "user.email=alex@example.invalid",
    "commit",
    "-q",
    "-m",
    "Extract the frame",
  );
};

/** One file written but not staged, and one the repository does not know: the dirty mark. */
export const dirty = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.write("README.md", "# orders-api\n\nThe retry honours Retry-After.\n");
  ctx.write("notes.txt", "call the forge about the release\n");
};

/** The same checkout with a GitHub remote, for a press that opens the git sheet. */
export const withRemote = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.git("remote", "add", "origin", "https://github.com/acme/orders-api.git");
};

/** A folder that is no repository: the footer keeps its words and draws no branch. */
export const plain = (ctx: SetupContext) => {
  ctx.write("README.md", "# a folder, not a checkout\n");
};

/** The apps a press may start, stubbed so a scenario never opens a real editor or browser. */
const app = (name: string) =>
  `#!/bin/sh\necho "${name} $*" >> "$(dirname "$0")/../launched.log"\nexit 0\n`;

/** The terminal readiness check must not depend on the developer's installed terminal. */
const TERMINAL = `#!/bin/sh
[ "$1" = --print-id ] && { echo stub.desktop; exit 0; }
printf 'xdg-terminal-exec %s\\n' "$*" >> "$(dirname "$0")/../launched.log"
`;

/**
 * A machine with every app the `open` plugin offers, each a stand-in: what its folder menu lists
 * is the same on a developer's machine and on CI, whatever either has installed.
 */
export const machine = {
  bin: {
    ...Object.fromEntries(
      ["code", "xdg-open", "open", "nautilus", "smerge", "zed", "zeditor"].map((n) => [n, app(n)]),
    ),
    "xdg-terminal-exec": TERMINAL,
  },
  hide: ["smerge", "zed", "zeditor", "xdg-terminal-exec"],
};

/**
 * A branch long enough to squeeze the line at 70 columns, in a checkout whose folder name is not
 * the branch, so the name is worth its columns.
 */
export const LONG_BRANCH = "release/2026-11-payments-integration-train-for-the-eu-region";

/**
 * `gh` with no pull request for the branch, as the real one answers: what every scenario that is
 * not about checks finds on its PATH, so the row's watch never reaches GitHub and draws no mark.
 */
export const GH_NONE = '#!/bin/sh\necho "no pull requests found for branch" >&2\nexit 1\n';

/** One `gh pr checks` line: `name<TAB>state<TAB>duration<TAB>url`. */
export const checkLine = (name: string, state: string) =>
  `${name}\\t${state}\\t12s\\thttps://github.com/acme/orders-api/actions/runs/1/job/${name}`;

/** `gh pr view --json url,number,state,isDraft` for an open pull request: the row's glyph. */
export const PR_VIEW = `[ "$1 $2" = "pr view" ] && { echo '{"url":"https://github.com/acme/orders-api/pull/7","number":7,"state":"OPEN","isDraft":false}'; exit 0; }`;

/**
 * `gh pr checks --watch` for a pull request whose checks are running: it prints the table with one
 * of three done, then holds until the scenario writes `release` in the run folder, prints the
 * table with all three passed and ends, as the real watch ends once nothing is pending.
 */
export const GH_CHECKS = `#!/bin/sh
${PR_VIEW}
[ "$1 $2 $3" = "pr checks --watch" ] || { echo "no pull requests found for branch" >&2; exit 1; }
printf '${[checkLine("build", "pending"), checkLine("lint", "pass"), checkLine("test", "pending")].join("\\n")}\\n'
while [ ! -e "$(dirname "$0")/../release" ]; do sleep 0.1; done
printf '${[checkLine("build", "pass"), checkLine("lint", "pass"), checkLine("test", "pass")].join("\\n")}\\n'
`;

/**
 * A hermetic session with a canned reply (`turns` is what a hermetic run needs). The row replaces
 * pi's footer, which is where its context meter would have been: the driver is told what a ready
 * prompt looks like here.
 */
export const start = {
  hermetic: true,
  // No scenario reaches GitHub: the row's watch finds no pull request unless one stands in.
  bin: { gh: GH_NONE },
  turns: [{ text: "The row is drawn by the footer plugin." }],
  ready: /Replay \(fixture\)/,
};

/** The same checkout with its HEAD detached, so the footer has no branch name to show. */
export const detached = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.git("checkout", "-q", "--detach", "HEAD");
};

/** A changed file that is staged but not committed: the branch's mark is the quieter one. */
export const staged = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.write("README.md", "# orders-api\n\nThe retry honours Retry-After.\n");
  ctx.git("add", "README.md");
};

/**
 * A merge in progress that stopped on a conflict: the footer has an operation to name, a conflict
 * count, and a branch that is still checked out.
 */
export const merging = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.git("checkout", "-q", "-b", "feature/retry-policy");
  ctx.write("README.md", "# orders-api\n\nRetry twice, then give up.\n");
  ctx.git("commit", "-q", "-am", "Retry twice");
  ctx.git("checkout", "-q", BRANCH);
  ctx.write("README.md", "# orders-api\n\nRetry five times, with jitter.\n");
  ctx.git("commit", "-q", "-am", "Retry with jitter");
  try {
    ctx.git("merge", "feature/retry-policy");
  } catch {
    // The conflict is the fixture: git exits non-zero and leaves MERGE_HEAD behind.
  }
};

/** A branch whose name is wide characters, so the row's measure is cells and not characters. */
export const WIDE_BRANCH = "功能/重构分支名称很长";
export const wideBranch = (ctx: SetupContext) => checkout(ctx, WIDE_BRANCH);

/**
 * `git` and its identity for a scenario where the session itself runs git: the person's global and
 * system configuration stay out of it, as they do for the fixture's own commits.
 */
export const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "e2e",
  GIT_AUTHOR_EMAIL: "e2e@example.invalid",
  GIT_COMMITTER_NAME: "e2e",
  GIT_COMMITTER_EMAIL: "e2e@example.invalid",
};

/**
 * A configuration file of the host's own beside the checkout, and the variable that names it: what
 * a machine's Home Manager would write for the row. `config` is the JSON text, so a scenario can
 * hand in one that parses and one that does not.
 */
export const withConfig = (config: string) => (ctx: SetupContext) => {
  checkout(ctx);
  writeFileSync(join(ctx.runDir, "footer.json"), config);
};

/** Where a scenario's `PI_FOOTER_CONFIG` points: the run's own folder, never the person's. */
export const CONFIG_ENV = { PI_FOOTER_CONFIG: `${RUN_DIR}/footer.json` };

/** The same file named by the variable the row was configured with while it was the frame's footer. */
export const LEGACY_CONFIG_ENV = { PI_CHROME_CONFIG: `${RUN_DIR}/footer.json` };

/**
 * An `open.json` with more apps than the popover holds, long labels and wide characters, and every
 * other one missing from the machine: the rows the window hides, and the rows that say why they
 * cannot run. It is written where a run's `XDG_CONFIG_HOME` points, never in the person's own.
 */
export const crowd = (ctx: SetupContext) => {
  const labels = [
    "Neovim in the terminal with the project's long-named profile and plugins",
    "日本語のエディタ（プロジェクトを開く）",
    "Review the checkout in the browser-based editor on the company's intranet",
    "Helix",
    "Emacs, started as a daemon with a very long server name",
    "Kakoune",
    "ターミナルで開く長い名前のアプリケーション",
    "Micro",
  ];
  const dir = join(configHome(ctx.runDir), "agents");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "open.json"),
    JSON.stringify({
      apps: labels.map((label, i) => ({
        id: `custom-${i + 1}`,
        label,
        // Every other one has no program on the machine, so its row keeps its place and says so.
        command: i % 2 === 0 ? "code" : "missing-stub",
        dir: ["{dir}"],
      })),
    }),
  );
};

/**
 * A rebase stopped on a conflict: git leaves `rebase-merge/` with its step, and HEAD detached
 * until it is finished or aborted.
 */
export const rebasing = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.git("checkout", "-q", "-b", "feature/retry-policy");
  ctx.write("README.md", "# orders-api\n\nRetry twice, then give up.\n");
  ctx.git("commit", "-q", "-am", "Retry twice");
  ctx.git("checkout", "-q", BRANCH);
  ctx.write("README.md", "# orders-api\n\nRetry five times, with jitter.\n");
  ctx.git("commit", "-q", "-am", "Retry with jitter");
  try {
    ctx.git("rebase", "feature/retry-policy");
  } catch {
    // The conflict is the fixture: git stops and leaves the rebase in progress.
  }
};

/** A cherry-pick stopped on a conflict: git leaves `CHERRY_PICK_HEAD` behind. */
export const cherryPicking = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.git("checkout", "-q", "-b", "feature/retry-policy");
  ctx.write("README.md", "# orders-api\n\nRetry twice, then give up.\n");
  ctx.git("commit", "-q", "-am", "Retry twice");
  ctx.git("checkout", "-q", BRANCH);
  ctx.write("README.md", "# orders-api\n\nRetry five times, with jitter.\n");
  ctx.git("commit", "-q", "-am", "Retry with jitter");
  try {
    ctx.git("cherry-pick", "feature/retry-policy");
  } catch {
    // A conflicting pick stops with CHERRY_PICK_HEAD, which is the state to draw.
  }
};

/** A revert stopped on a conflict: git leaves `REVERT_HEAD` behind. */
export const reverting = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.write("README.md", "# orders-api\n\nRetry twice, then give up.\n");
  ctx.git("commit", "-q", "-am", "Retry twice");
  ctx.write("README.md", "# orders-api\n\nRetry five times, with jitter.\n");
  ctx.git("commit", "-q", "-am", "Retry with jitter");
  try {
    ctx.git("revert", "--no-edit", "HEAD~1");
  } catch {
    // Reverting the older change over the newer one stops with REVERT_HEAD.
  }
};

/**
 * `gh pr checks --watch` for a pull request with a failed check among running ones: lint failed,
 * test passed, build still runs, and the watch holds there.
 */
export const GH_CHECKS_FAILING = `#!/bin/sh
${PR_VIEW}
[ "$1 $2 $3" = "pr checks --watch" ] || { echo "no pull requests found for branch" >&2; exit 1; }
printf '${[checkLine("build", "pending"), checkLine("lint", "fail"), checkLine("test", "pass")].join("\\n")}\\n'
sleep 600
`;
