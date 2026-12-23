/**
 * The apps a checkout, a file or a link can be handed to: a built-in table, the person's
 * `open.json` laid over it, and the argv each app is started with. Pure: a harness reads the
 * file, runs the probe and starts the process, so a Claude mod and a pi extension share this.
 */

export type Platform = "mac" | "linux" | "windows";

export type Target =
  | { kind: "dir"; dir: string }
  /** `dir` is where a terminal app starts; the file's own folder when it is not given. */
  | { kind: "file"; file: string; line?: number; dir?: string }
  | { kind: "url"; url: string };

export type TargetKind = Target["kind"];

export type App = {
  id: string;
  label: string;
  /** Executable names, tried in order: the first one installed runs. */
  command: string[];
  /** A path that must exist for the app to count as installed, e.g. a macOS bundle. */
  requires?: string;
  /**
   * Arguments that ask the found command whether the app is set up: it runs with them, and an exit
   * other than 0 means it is not (`xdg-terminal-exec --print-id` when no terminal is chosen).
   */
  ready?: string[];
  /** The arguments for each kind of target; an app without one is not offered for it. */
  dir?: string[];
  file?: string[];
  url?: string[];
  /** A terminal program: it is started inside a new window of the `terminal` app. */
  terminal?: boolean;
};

export type Config = {
  /** Every app on offer, the person's own first and in their order. */
  apps: App[];
  /** Hosts of self-hosted forges and the forge each one runs. */
  forges: Record<string, string>;
  /** What in the file was left out, and why; for a notice. */
  problems: string[];
};

/** The id of the app that opens a shell, which `terminal: true` apps are started in. */
export const TERMINAL = "terminal";
/** The id of the app that opens a link. */
export const BROWSER = "browser";

/** The apps offered with no configuration at all, in the order they are listed. */
export const builtinApps = (platform: Platform): App[] =>
  platform === "mac"
    ? [
        {
          id: "code",
          label: "VS Code",
          command: ["code", "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"],
          dir: ["{dir}"],
          file: ["--reuse-window", "--goto", "{file}:{line}"],
        },
        {
          id: "zed",
          label: "Zed",
          command: ["zed", "/Applications/Zed.app/Contents/MacOS/cli"],
          dir: ["{dir}"],
          file: ["{file}:{line}"],
        },
        {
          id: "smerge",
          label: "Sublime Merge",
          command: ["smerge", "/Applications/Sublime Merge.app/Contents/SharedSupport/bin/smerge"],
          dir: ["{dir}"],
        },
        { id: "files", label: "Finder", command: ["open"], dir: ["{dir}"] },
        { id: TERMINAL, label: "Terminal", command: ["open"], dir: ["-a", "Terminal", "{dir}"] },
        { id: BROWSER, label: "Browser", command: ["open"], url: ["{url}"] },
      ]
    : platform === "windows"
      ? [
          {
            id: "code",
            label: "VS Code",
            command: ["code.cmd", "code"],
            dir: ["{dir}"],
            file: ["--reuse-window", "--goto", "{file}:{line}"],
          },
          {
            id: "smerge",
            label: "Sublime Merge",
            command: ["smerge.exe", "smerge"],
            dir: ["{dir}"],
          },
          { id: "files", label: "Explorer", command: ["explorer.exe"], dir: ["{dir}"] },
          { id: TERMINAL, label: "Windows Terminal", command: ["wt.exe"], dir: ["-d", "{dir}"] },
          {
            id: BROWSER,
            label: "Browser",
            command: ["rundll32.exe"],
            url: ["url.dll,FileProtocolHandler", "{url}"],
          },
        ]
      : [
          {
            id: "code",
            label: "VS Code",
            command: ["code"],
            dir: ["{dir}"],
            // `code` lands in the focused window only when told.
            file: ["--reuse-window", "--goto", "{file}:{line}"],
          },
          // `zed` from the upstream build, `zeditor` from nixpkgs.
          {
            id: "zed",
            label: "Zed",
            command: ["zed", "zeditor"],
            dir: ["{dir}"],
            file: ["{file}:{line}"],
          },
          { id: "smerge", label: "Sublime Merge", command: ["smerge"], dir: ["{dir}"] },
          { id: "files", label: "Files", command: ["nautilus", "xdg-open"], dir: ["{dir}"] },
          {
            id: TERMINAL,
            label: "Terminal",
            command: ["xdg-terminal-exec"],
            dir: ["--dir={dir}"],
            ready: ["--print-id"],
          },
          { id: BROWSER, label: "Browser", command: ["xdg-open"], url: ["{url}"] },
        ];

/**
 * Where the person's configuration is: `$XDG_CONFIG_HOME/agents/open.json`. A relative
 * `XDG_CONFIG_HOME` is ignored, as the XDG spec says.
 */
export const configPath = (env: { XDG_CONFIG_HOME?: string; HOME?: string }) => {
  const config = env.XDG_CONFIG_HOME?.startsWith("/") ? env.XDG_CONFIG_HOME : undefined;
  const base = config ?? (env.HOME?.startsWith("/") ? `${env.HOME}/.config` : undefined);
  return base ? `${base}/agents/open.json` : undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? (value as string[])
    : undefined;

const KINDS = ["dir", "file", "url"] as const;

/**
 * Ids an app of `open.json` may not take: rows and controls of a menu are found by id, so an app
 * named like one would take it over. `copy` is the folder menu's Copy path row, `more` the
 * graphical list's control for the rest of its rows, and the `frame:` and `kit-` ids are the kit's
 * own (the frame's Close and its answers, the terminal's key ring and number keys).
 */
export const isReservedId = (id: string) =>
  id === "copy" || id === "more" || id.startsWith("frame:") || id.startsWith("kit-");

/**
 * One entry of the file's `apps`, laid over the built-in app of the same id when there is one.
 * @returns The app, `null` for an entry that hides a built-in one, or why it was left out.
 */
function readApp(raw: unknown, at: number, base: App | undefined): App | null | string {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id)
    return `apps[${at}] has no "id"; left out`;
  const where = `apps[${at}] (${raw.id})`;
  if (isReservedId(raw.id)) return `${where}: "${raw.id}" is a reserved id; left out`;
  if (raw.hidden === true) return null;
  const app: App = base ? { ...base } : { id: raw.id, label: raw.id, command: [] };
  if (raw.label !== undefined) {
    if (typeof raw.label !== "string") return `${where}: "label" is not a string; left out`;
    app.label = raw.label;
  }
  if (raw.command !== undefined) {
    const command = typeof raw.command === "string" ? [raw.command] : strings(raw.command);
    if (!command?.length || command.some((name) => !name))
      return `${where}: "command" is not a name or a list of names; left out`;
    app.command = command;
    // The built-in app's bundle says nothing about another command.
    delete app.requires;
    delete app.ready;
  }
  if (raw.requires !== undefined) {
    if (typeof raw.requires !== "string") return `${where}: "requires" is not a path; left out`;
    app.requires = raw.requires;
  }
  if (raw.ready !== undefined) {
    if (raw.ready === null) delete app.ready;
    else {
      const ready = strings(raw.ready);
      if (!ready) return `${where}: "ready" is not a list of arguments; left out`;
      app.ready = ready;
    }
  }
  for (const kind of KINDS) {
    if (raw[kind] === undefined) continue;
    if (raw[kind] === null) {
      delete app[kind];
      continue;
    }
    const args = strings(raw[kind]);
    if (!args) return `${where}: "${kind}" is not a list of arguments; left out`;
    app[kind] = args;
  }
  if (raw.terminal !== undefined) {
    if (typeof raw.terminal !== "boolean") return `${where}: "terminal" is not true or false`;
    app.terminal = raw.terminal;
  }
  if (app.command.length === 0) return `${where} has no "command"; left out`;
  if (!KINDS.some((kind) => app[kind])) return `${where} takes no "dir", "file" or "url"; left out`;
  return app;
}

/**
 * The apps and forges for a platform: the file's own apps first, in its order, then the built-in
 * ones it does not name. A file that is missing or does not parse leaves the built-in table.
 * @param text The contents of `open.json`, if it exists.
 */
export function readConfig(text: string | undefined, platform: Platform): Config {
  const builtin = builtinApps(platform);
  const config: Config = { apps: builtin, forges: {}, problems: [] };
  if (text === undefined || text.trim() === "") return config;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    config.problems.push(
      `open.json is not JSON: ${error instanceof Error ? error.message : error}`,
    );
    return config;
  }
  if (!isRecord(raw)) {
    config.problems.push("open.json is not an object");
    return config;
  }
  if (raw.forges !== undefined) {
    if (!isRecord(raw.forges)) config.problems.push('"forges" is not an object; left out');
    else
      for (const [host, forge] of Object.entries(raw.forges)) {
        if (typeof forge === "string") config.forges[host.toLowerCase()] = forge;
        else config.problems.push(`forges.${host} is not a forge's name; left out`);
      }
  }
  if (raw.apps === undefined) return config;
  if (!Array.isArray(raw.apps)) {
    config.problems.push('"apps" is not a list; left out');
    return config;
  }
  const named: App[] = [];
  const seen = new Set<string>();
  raw.apps.forEach((entry, at) => {
    const id = isRecord(entry) && typeof entry.id === "string" ? entry.id : undefined;
    if (id !== undefined && seen.has(id)) {
      config.problems.push(`apps[${at}] (${id}) is listed twice; the first one counts`);
      return;
    }
    const app = readApp(
      entry,
      at,
      builtin.find((b) => b.id === id),
    );
    if (typeof app === "string") config.problems.push(app);
    // A hidden or a broken entry still takes the built-in app of its id off the list.
    if (id !== undefined) seen.add(id);
    if (app !== null && typeof app !== "string") named.push(app);
  });
  config.apps = [...named, ...builtin.filter((b) => !seen.has(b.id))];
  return config;
}

/** What is installed: each command found, by the name it was asked for, and each path that exists. */
export type Installed = {
  commands: ReadonlyMap<string, string>;
  paths: ReadonlySet<string>;
  /** Ids of installed apps whose `ready` check failed; absent when none was run. */
  unready?: ReadonlySet<string>;
};

// Prints `c<TAB>name<TAB>path` for a command on PATH and `p<TAB>path` for a path that exists.
const PROBE = `mode=c
for a; do
  if [ "$a" = -- ]; then mode=p; continue; fi
  if [ "$mode" = p ]; then [ -e "$a" ] && printf 'p\\t%s\\n' "$a"; continue; fi
  found=$(command -v "$a" 2>/dev/null) && [ -n "$found" ] && printf 'c\\t%s\\t%s\\n' "$a" "$found"
done
exit 0`;

/**
 * The command that finds out which of the apps are installed; `readProbe` reads what it prints.
 * A command is looked for on the session's `PATH`, so one that is elsewhere is named by its path.
 */
export function probeArgv(apps: readonly App[]): string[] {
  const commands = [...new Set(apps.flatMap((app) => app.command))];
  const paths = [...new Set(apps.flatMap((app) => (app.requires ? [app.requires] : [])))];
  return ["sh", "-c", PROBE, "sh", ...commands, "--", ...paths];
}

export function readProbe(stdout: string): Installed {
  const commands = new Map<string, string>();
  const paths = new Set<string>();
  for (const line of stdout.split("\n")) {
    const [kind, first, second] = line.split("\t");
    if (kind === "c" && first && second) commands.set(first, second);
    else if (kind === "p" && first) paths.add(first);
  }
  return { commands, paths };
}

/** One readiness check to run: the app it is for and the whole command. */
export type ReadyCheck = { id: string; argv: string[] };

/**
 * The checks to run for what is installed: each installed app's `ready` arguments behind its found
 * command. Run each one, and pass the ids of those that did not exit 0 as `Installed.unready`.
 */
export function readyChecks(apps: readonly App[], installed: Installed): ReadyCheck[] {
  return apps.flatMap((app) => {
    if (!app.ready) return [];
    if (app.requires !== undefined && !installed.paths.has(app.requires)) return [];
    const found = app.command.map((name) => installed.commands.get(name)).find(Boolean);
    return found ? [{ id: app.id, argv: [found, ...app.ready] }] : [];
  });
}

/** An app as a target's menu offers it: how it starts, or why it cannot. */
export type Choice = {
  app: App;
  /** The whole command; none when the app cannot run. */
  argv?: string[];
  /** The directory it starts in. */
  cwd?: string;
  /** Why it cannot run, in a few words. */
  unavailable?: string;
};

const parent = (path: string) => {
  const cut = path.replace(/\/+$/, "").lastIndexOf("/");
  return cut > 0 ? path.slice(0, cut) : "/";
};

/** The folder a target's app starts in. */
const cwdOf = (target: Target) =>
  target.kind === "dir"
    ? target.dir
    : target.kind === "file"
      ? (target.dir ?? parent(target.file))
      : undefined;

/**
 * An app's arguments for a target, its placeholders filled; a file with no line loses `:{line}`.
 * Each value goes in through a function, so a `$&` or `$$` in a path or a link stays as it is.
 */
function fill(args: readonly string[], target: Target): string[] {
  const line =
    target.kind === "file" && target.line !== undefined ? String(target.line) : undefined;
  const dir = cwdOf(target);
  const put = (text: string, name: string, value: string) => text.replaceAll(name, () => value);
  return args.map((arg) => {
    let out =
      line === undefined ? put(put(arg, ":{line}", ""), "{line}", "1") : put(arg, "{line}", line);
    if (dir !== undefined) out = put(out, "{dir}", dir);
    if (target.kind === "file") out = put(out, "{file}", target.file);
    if (target.kind === "url") out = put(out, "{url}", target.url);
    return out;
  });
}

/** `open -a Terminal` and the like: a macOS app takes a folder, and nothing to run in it. */
const runsPrograms = (shell: App) => !/(^|\/)open$/.test(shell.command[0] ?? "");

/** The app's own command for a target: its first installed executable and the filled arguments. */
function own(app: App, installed: Installed, target: Target): string[] | undefined {
  const args = app[target.kind];
  if (!args) return undefined;
  if (app.requires !== undefined && !installed.paths.has(app.requires)) return undefined;
  const found = app.command.map((name) => installed.commands.get(name)).find(Boolean);
  return found ? [found, ...fill(args, target)] : undefined;
}

/**
 * The apps that take a target, in the list's order. One that is not installed keeps its place and
 * says why, so the rows never move.
 */
export function choices(apps: readonly App[], installed: Installed, target: Target): Choice[] {
  const cwd = cwdOf(target);
  const shell = apps.find((app) => app.id === TERMINAL);
  return apps
    .filter((app) => app[target.kind])
    .map((app): Choice => {
      const argv = own(app, installed, target);
      if (!argv) return { app, unavailable: "not installed" };
      if (installed.unready?.has(app.id)) return { app, unavailable: "not set up" };
      if (!app.terminal) return { app, argv, cwd };
      const window =
        shell && cwd !== undefined && runsPrograms(shell) && !installed.unready?.has(shell.id)
          ? own(shell, installed, { kind: "dir", dir: cwd })
          : undefined;
      return window
        ? { app, argv: [...window, ...argv], cwd }
        : { app, unavailable: "no terminal to run it in" };
    });
}

/** The app a target goes to when nobody picks: the first one in the list that can run. */
export const preferred = (offered: readonly Choice[]): Choice | undefined =>
  offered.find((choice) => choice.argv);

/**
 * Put before a command, starts it without waiting: its output is closed and, where `setsid` is
 * there (Linux, GNU or busybox), it gets a session of its own, so it outlives the call that
 * started it. A background child of a shell without job control leads no process group, so
 * `setsid` needs no `-f`, which busybox lacks.
 */
export const DETACH = [
  "sh",
  "-c",
  'exec >/dev/null 2>&1 </dev/null; if command -v setsid >/dev/null; then setsid "$@" & else "$@" & fi',
  "sh",
];

/**
 * The argv that opens `target` with the platform's opener, detached: `xdg-open`, `open` on
 * `darwin`/`mac`, or `rundll32.exe` on `win32`/`windows`. The target is one positional argument
 * after the opener, never part of the `sh -c` text, so a space, a quote or a `$( )` in it is only
 * a character. `undefined` for a target that starts with `-`, which an opener would read as an
 * option.
 */
export const opener = (
  target: string,
  platform: string = (globalThis as { process?: { platform?: string } }).process?.platform ?? "",
): string[] | undefined => {
  if (target.startsWith("-")) return undefined;
  if (platform === "win32" || platform === "windows") {
    return ["rundll32.exe", "url.dll,FileProtocolHandler", target];
  }
  const cmd = platform === "darwin" || platform === "mac" ? "open" : "xdg-open";
  return [...DETACH, cmd, target];
};
