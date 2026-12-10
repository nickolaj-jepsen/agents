/**
 * What both halves do to fill a menu and to carry a press out, over a `Host` that runs the
 * commands, reads `open.json` and talks to the person. Pure: the Claude mod's host is the engine,
 * pi's is node, and the commands, their order and the words said are the same in both.
 */
import { openConfig, type Host as ContractHost } from "@agents/host/contract.ts";
import { BROWSER, choices, preferred } from "@agents/launch/apps.ts";
import {
  GH_TIMEOUT_MS,
  GIT_TIMEOUT_MS,
  gatherGit,
  lookupPr,
  type Run,
} from "@agents/status/gather.ts";
import { type LoadHost, type Loaded, loadApps as loadOver } from "@agents/launch/load.ts";
import {
  chooseRemote,
  folderMenu,
  forgesOf,
  gitMenu,
  type Menu,
  type MenuKind,
  remoteNames,
  type PrAnswer,
  type Row,
} from "./menus.ts";

/** How long git, the probe and a start may take; `gh` asks the network, so it gets longer. */
export { GH_TIMEOUT_MS, GIT_TIMEOUT_MS };
/** How long an app's readiness check may take. */
export const READY_TIMEOUT_MS = 1500;
/**
 * How long after the rows come or change a press is not taken: one meant for the screen before (an
 * Enter pressed twice for the command) would otherwise start the preselected row.
 */
export const SETTLE_MS = 600;

export const TITLES: Record<MenuKind, string> = { git: "Git", folder: "Open folder" };

/** `/open plan` is the checkout's notes, as the personal frame offered before open owned `/open`. */
export const PLAN_ARG = "plan";

/** Whether `/open`'s arguments ask for the notes rather than the folder menu. */
export const planRequested = (args: string) => args.trim() === PLAN_ARG;

/** The one argument `/open` takes, offered while it is typed. */
export const openArgumentCompletions = (prefix: string) =>
  PLAN_ARG.startsWith(prefix.trim())
    ? [{ value: PLAN_ARG, label: PLAN_ARG, description: "this checkout's notes" }]
    : null;

/** The two commands: the name typed, the menu it opens, and what the command list says of it. */
export const COMMANDS = [
  {
    name: "git",
    kind: "git",
    description: "Open the git menu: the repository, branch and pull request on the forge",
  },
  {
    name: "open",
    kind: "folder",
    description: "Open the folder menu: this checkout in an editor, file manager or terminal",
  },
] as const satisfies readonly { name: string; kind: MenuKind; description: string }[];

/**
 * What a harness gives to fill a menu: the shared host's processes and the files and platform
 * `open.json` is read through (`openConfig`), and a way to tell the person what it got wrong.
 */
export type Host = Pick<ContractHost, "run" | "env" | "stat" | "read" | "platform"> & {
  /** Tells the person what `open.json` got wrong; never called with none. */
  report(problems: readonly string[]): void;
};

/** What a harness gives to carry a press out. */
export type PressHost = Host & {
  copy(text: string): Promise<{ isCopied: true } | { isCopied: false; reason: string }>;
  /** Starts an app without waiting for it; false when it would not start. */
  start(argv: string[], cwd?: string): Promise<boolean>;
  /** One line to the person: what happened, or as a `warning` what did not. */
  say(text: string, tone: "info" | "warning"): void;
  /**
   * Takes a row that names another plugin's command: whether a plugin owns it. The host runs it
   * once the menu is closed, since the command opens an experience of its own. Absent on a host
   * that cannot run one, and then the row says so.
   */
  runCommand?(command: string): boolean;
};

/** The row the keyboard is on: the one it was moved to, else the menu's own pick, else the first. */
export const focusOf = (m: Menu | null, at: string | null | undefined) =>
  m?.rows?.find((r) => r.id === at)?.id ?? m?.preferred ?? m?.rows?.[0]?.id;

/** What `open.json` got wrong as one line: the first problem, and how many more there are. */
export function problemsText(problems: readonly string[]): string | undefined {
  if (problems.length === 0) return undefined;
  const rest = problems.length > 1 ? ` (and ${problems.length - 1} more)` : "";
  return `open.json: ${problems[0]}${rest}`;
}

/** One read-only git command; anything it refuses is an empty answer. */
const git = async (host: Host, cwd: string, args: string[]) => {
  const r = await host.run(["git", "--no-optional-locks", "-C", cwd, ...args], {
    timeoutMs: GIT_TIMEOUT_MS,
  });
  return r?.exitCode === 0 ? r.stdout.trim() : "";
};

/**
 * Whether `gh` is on the session's `PATH`. The shared `run` answers nothing both for a program
 * that cannot start and for one that ran out of time, so a `gh` that said nothing is told apart
 * here: one that is installed could not say, one that is not is not installed.
 */
const ghInstalled = async (host: Host) =>
  (
    await host.run(["sh", "-c", 'command -v -- "$1" >/dev/null 2>&1', "sh", "gh"], {
      timeoutMs: GIT_TIMEOUT_MS,
    })
  )?.exitCode === 0;

/** The remote's default branch, then the local main/master refs, then `main`. */
async function defaultBranch(host: Host, cwd: string, remote: string) {
  const head = await git(host, cwd, [
    "symbolic-ref",
    "--quiet",
    "--short",
    `refs/remotes/${remote}/HEAD`,
  ]);
  if (head.startsWith(`${remote}/`)) return head.slice(remote.length + 1);
  for (const candidate of ["main", "master"]) {
    const ref = `refs/remotes/${remote}/${candidate}`;
    if (await git(host, cwd, ["rev-parse", "--verify", "--quiet", ref])) return candidate;
  }
  return "main";
}

/** The apps on offer and which of them are installed, asked once for each menu that opens. */
export type Apps = Loaded;

/** The loading `@agents/launch` does, over this host: `open.json` is read through it. */
const loaderOf = (host: Host): LoadHost => ({
  run: (argv, timeoutMs) => host.run(argv, { timeoutMs }),
  config: () => openConfig(host),
});

/**
 * `open.json` read, the session probed and each installed app's `ready` check run: the steps
 * `@agents/launch` keeps in order, with the probe getting the time git does and a check less.
 */
export const loadApps = (host: Host): Promise<Apps> =>
  loadOver(loaderOf(host), { probeMs: GIT_TIMEOUT_MS, readyMs: READY_TIMEOUT_MS });

const report = (host: Host, problems: readonly string[]) => {
  if (problems.length) host.report(problems);
};

export async function buildGit(host: Host, cwd: string): Promise<Menu> {
  const run: Run = (argv, { cwd, timeoutMs }) =>
    host.run(argv, { timeoutMs, ...(cwd ? { cwd } : {}) });
  const reading = await gatherGit(run, cwd, { untracked: false });
  if (reading.kind === "silent")
    return { kind: "git", title: TITLES.git, rows: [], error: "Git did not answer." };
  if (reading.kind === "none")
    return { kind: "git", title: TITLES.git, rows: [], error: "Not a git repository." };
  const status = reading.state;
  const branch = status.branch;
  const [config, branchRemote, mergeBase, found, apps] = await Promise.all([
    git(host, cwd, ["config", "--get-regexp", "^remote\\..*\\.url$"]),
    branch ? git(host, cwd, ["config", "--get", `branch.${branch}.remote`]) : "",
    branch ? git(host, cwd, ["config", "--get", `branch.${branch}.gh-merge-base`]) : "",
    lookupPr(run, cwd, status),
    loadApps(host),
  ]);
  const pr: PrAnswer =
    found.status === "silent"
      ? (await ghInstalled(host))
        ? "unknown"
        : "no-gh"
      : found.status === "failed"
        ? "unknown"
        : found.pr;
  const { forges, problems } = forgesOf(apps.config.forges);
  report(host, [...apps.config.problems, ...problems]);
  const remote = chooseRemote(config, branchRemote, forges);
  // Mirrors `gh pr create`: the branch's gh-merge-base, else the remote's default branch.
  const base = mergeBase || (remote ? await defaultBranch(host, cwd, remote.name) : "main");
  return gitMenu({ status, remote, base, pr, remoteNames: remoteNames(config) });
}

export async function buildFolder(host: Host, cwd: string): Promise<Menu> {
  const { config, installed } = await loadApps(host);
  report(host, config.problems);
  return folderMenu(cwd, choices(config.apps, installed, { kind: "dir", dir: cwd }));
}

/** A menu's rows, found. */
export const buildMenu = (host: Host, kind: MenuKind, cwd: string) =>
  kind === "git" ? buildGit(host, cwd) : buildFolder(host, cwd);

/** The command that opens a link: the first installed app that takes one. */
export async function browse(host: Host, url: string) {
  const { config, installed } = await loadApps(host);
  return preferred(choices(config.apps, installed, { kind: "url", url }))?.argv;
}

/**
 * Carries a row's press out and says how it went.
 * @returns Whether the menu closes: it stays for a row that cannot run, so the person reads why.
 */
export async function pressRow(host: PressHost, row: Row): Promise<"stay" | "close"> {
  if (!row.action) {
    host.say(`${row.label}: ${row.unavailable ?? "not available"}`, "info");
    return "stay";
  }
  const action = row.action;
  if (action.kind === "command") {
    if (host.runCommand?.(action.command)) return "close";
    host.say(`No /${action.command} plugin is installed`, "warning");
    return "stay";
  }
  if (action.kind === "copy") {
    const r = await host.copy(action.text);
    if (r.isCopied) host.say(`Copied the ${action.what}`, "info");
    else host.say(`Couldn't copy: ${r.reason}`, "warning");
    return "close";
  }
  const argv = action.kind === "url" ? await browse(host, action.url) : action.argv;
  if (!argv) {
    host.say(`No ${BROWSER} app is installed to open the link`, "warning");
    return "stay";
  }
  const cwd = action.kind === "launch" ? action.cwd : undefined;
  if (!(await host.start(argv, cwd))) host.say(`Couldn't start ${argv[0]}`, "warning");
  return "close";
}

/**
 * The menu as plain text, for where no menu can be drawn: each row with its number, its note, and
 * what a press would open, copy or start, or why it cannot.
 */
export function menuText(m: Menu): string {
  const head = m.context ? `${m.title}: ${m.context}` : m.title;
  if (m.error) return `${head}\n${m.error}`;
  const rows = (m.rows ?? []).map((row, i) => {
    const what = !row.action
      ? `unavailable, ${row.unavailable ?? "not available"}`
      : row.action.kind === "url"
        ? row.action.url
        : row.action.kind === "copy"
          ? row.action.text
          : row.action.kind === "command"
            ? `runs /${row.action.command}`
            : row.action.argv.join(" ");
    const note = row.action && row.description ? ` (${row.description})` : "";
    return `${i + 1}. ${row.label}${note}: ${what}`;
  });
  return [head, ...rows].join("\n");
}
