// What differs from one person's machine to the next, read from a file instead of written into
// the mods: which GitHub organisation is work, which agents the work queue starts, where the
// checkouts are, where the Linear key is, the space the tunnels go in, and each machine's color.
//
// The file is `$XDG_CONFIG_HOME/agents/herdr-ui.json` (see the README's "The machine's file").
// It is optional, and so is every key: a missing or wrong one takes its default and, when wrong,
// is named in `problems`. Pure, so the specs run it without Herdr; `machine-load.ts` reads the file.

/** The file's name under `$XDG_CONFIG_HOME/agents/`, beside the app table's `open.json`. */
export const MACHINE_FILE = "herdr-ui.json";

/**
 * Flexoki's accents, the 400s of its dark half, by name: what a machine's color may be called.
 * https://stephango.com/flexoki
 */
export const FLEXOKI = Object.freeze({
  red: "#D14D41",
  orange: "#DA702C",
  yellow: "#D0A215",
  green: "#879A39",
  cyan: "#3AA99F",
  blue: "#4385BE",
  purple: "#8B7EC8",
  magenta: "#CE5D97",
} as const);

export type FlexokiName = keyof typeof FLEXOKI;

export interface MachineFacts {
  checkouts: string[];
  workOrg: string | null;
  agents: { work: string; personal: string };
  linearKeyFile: string;
  tunnelSpace: string;
  machineColors: Record<string, string>;
  homeMachine: string | null;
  problems: string[];
}

/** What a machine with no file gets. */
export const DEFAULTS = Object.freeze({
  /** Folders that may hold checkouts, as globs under the home folder of each machine. */
  checkouts: Object.freeze(["dev/*"] as const),
  /** The GitHub organisation whose pull requests are Work; none, and every one is. */
  workOrg: null as string | null,
  /** The agent the work queue starts for a card of each tab, by its key in Herdr's programs. */
  agents: Object.freeze({ work: "claude", personal: "claude" } as const),
  /** The file holding a Linear personal API key; absent, and there is no Linear section. */
  linearKeyFile: "~/.config/workqueue/linear-api-key",
  /** The named space this computer's ssh tunnels are tabs of. */
  tunnelSpace: "tunnels",
  /** A color for each machine named, `""` for this computer; the others take the sidebar's own. */
  machineColors: Object.freeze({} as Record<string, string>),
  /** The machine the checkouts, the work queue and the notes are on; none, and it is this computer. */
  homeMachine: null as string | null,
});

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const hasControl = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
};

/** A program's key or a GitHub owner: letters, digits, dot, dash, underscore. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** One segment of a checkout glob: the same, and `*`. Never `.` or `..`. */
const SEGMENT = /^[A-Za-z0-9._*-]+$/;
const HEX = /^#[0-9a-f]{6}$/i;

/** A machine's color as `#rrggbb`: a Flexoki accent by name, or a `#rrggbb` of its own. */
export function machineColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (HEX.test(value)) return value.toUpperCase();
  return Object.hasOwn(FLEXOKI, value) ? FLEXOKI[value as FlexokiName] : undefined;
}

/**
 * A checkout glob as it is safe to put in a shell script: relative to home, of plain segments
 * and stars. With `~/` in front or a slash behind it is the same glob; anything else is refused.
 */
export function checkoutGlob(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parts = value.replace(/^~\//, "").replace(/\/+$/, "").split("/");
  if (parts.length === 0 || parts.length > 8) return undefined;
  if (!parts.every((p) => SEGMENT.test(p) && p !== "." && p !== "..")) return undefined;
  return parts.join("/");
}

/**
 * The words of a `for d in ...` over the checkout folders: each is `"$HOME"/<glob>/`, which
 * matches folders only. The globs have passed `checkoutGlob`, so nothing in them needs quoting.
 */
export const checkoutWords = (checkouts: readonly string[]): string =>
  checkouts.map((glob) => `"$HOME"/${glob}/`).join(" ");

/** `~` and `~/x` under `home`; any other path as it is. */
export const underHome = (path: string, home: string): string =>
  path === "~" ? home : path.startsWith("~/") ? `${home}${path.slice(1)}` : path;

/** Where the file is: `$XDG_CONFIG_HOME/agents/`, or `~/.config/agents/`. */
export function machinePath({
  HOME,
  XDG_CONFIG_HOME,
}: {
  HOME?: string;
  XDG_CONFIG_HOME?: string;
}): string | undefined {
  const base = XDG_CONFIG_HOME || (HOME ? `${HOME}/.config` : undefined);
  return base ? `${base}/agents/${MACHINE_FILE}` : undefined;
}

/**
 * The machine's facts from the file's text: every key of `DEFAULTS`, plus `problems`, one line
 * for each thing in the file that was not taken. No text (no file) is the defaults and no problem.
 */
export function machineFacts(text?: string | null): MachineFacts {
  const facts: MachineFacts = {
    checkouts: [...DEFAULTS.checkouts],
    workOrg: DEFAULTS.workOrg,
    agents: { ...DEFAULTS.agents },
    linearKeyFile: DEFAULTS.linearKeyFile,
    tunnelSpace: DEFAULTS.tunnelSpace,
    machineColors: {},
    homeMachine: DEFAULTS.homeMachine,
    problems: [],
  };
  if (text === undefined || text === null || String(text).trim() === "") return facts;
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    facts.problems.push(`${MACHINE_FILE} is not JSON`);
    return facts;
  }
  if (!isRecord(file)) {
    facts.problems.push(`${MACHINE_FILE} is not an object`);
    return facts;
  }
  const bad = (key: string, want: string) => facts.problems.push(`${key} is not ${want}`);

  if (file.checkouts !== undefined) {
    const globs = Array.isArray(file.checkouts) ? file.checkouts.map(checkoutGlob) : [undefined];
    if (globs.length > 32 || globs.some((g) => g === undefined))
      bad("checkouts", "a list of folders under home, such as dev/*");
    else facts.checkouts = [...new Set(globs.filter((g): g is string => g !== undefined))];
  }

  const queue = file.workqueue;
  if (queue !== undefined && !isRecord(queue)) bad("workqueue", "an object");
  else if (queue) {
    if (queue.workOrg !== undefined && queue.workOrg !== null) {
      if (typeof queue.workOrg === "string" && NAME.test(queue.workOrg))
        facts.workOrg = queue.workOrg;
      else bad("workqueue.workOrg", "a GitHub organisation's name");
    }
    if (queue.agents !== undefined) {
      if (!isRecord(queue.agents)) bad("workqueue.agents", "an object");
      else
        for (const tab of ["work", "personal"] as const) {
          const key = queue.agents[tab];
          if (key === undefined) continue;
          if (typeof key === "string" && NAME.test(key)) facts.agents[tab] = key;
          else bad(`workqueue.agents.${tab}`, "a program's key");
        }
    }
    if (queue.linearKeyFile !== undefined) {
      const path = queue.linearKeyFile;
      const ok =
        typeof path === "string" &&
        path.length <= 1024 &&
        !hasControl(path) &&
        (path.startsWith("/") || path.startsWith("~/"));
      if (ok) facts.linearKeyFile = path;
      else bad("workqueue.linearKeyFile", "an absolute path, or one under ~/");
    }
  }

  const tunnels = file.tunnels;
  if (tunnels !== undefined && !isRecord(tunnels)) bad("tunnels", "an object");
  else if (tunnels?.space !== undefined) {
    const name = tunnels.space;
    const ok =
      typeof name === "string" && name.trim() === name && name.length > 0 && name.length <= 40;
    if (ok && !hasControl(name)) facts.tunnelSpace = name;
    else bad("tunnels.space", "a space's name");
  }

  const machines = file.machines;
  if (machines !== undefined && !isRecord(machines)) bad("machines", "an object");
  else if (machines?.colors !== undefined) {
    if (!isRecord(machines.colors)) bad("machines.colors", "an object");
    else {
      const taken: [string, string][] = [];
      for (const [name, value] of Object.entries(machines.colors).slice(0, 64)) {
        const color = machineColor(value);
        if (name.length <= 64 && !hasControl(name) && color) taken.push([name, color]);
        else
          bad(
            `machines.colors[${JSON.stringify(name.slice(0, 64))}]`,
            `a Flexoki color (${Object.keys(FLEXOKI).join(", ")}) or #rrggbb`,
          );
      }
      // Own keys only, whatever a machine is called (`__proto__` too).
      facts.machineColors = Object.fromEntries(taken);
    }
  }
  if (isRecord(machines) && machines.home !== undefined && machines.home !== null) {
    const name = machines.home;
    if (typeof name === "string" && name !== "" && name.length <= 64 && !hasControl(name))
      facts.homeMachine = name;
    else bad("machines.home", "a machine's name");
  }
  return facts;
}
