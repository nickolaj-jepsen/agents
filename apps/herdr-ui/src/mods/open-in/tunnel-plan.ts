// A Ctrl-click on a `localhost` link printed on another machine: the page is served there, so it
// is reached through `ssh -L` from this machine. Pure: `link.ts` asks Herdr and runs the result.
// The link is whatever a program printed, so only its port, checked to be a number, reaches ssh.
// The host is the clicked terminal's machine, never anything the link says.

import { choices, preferred, type App, type Installed } from "@agents/launch/apps.ts";
import { DEFAULTS } from "../../shared/machine.ts";
import { programOf } from "../../shared/platform.ts";
import { hostOf, type LinkClick, type MachineEntry } from "./link-plan.ts";

export interface LoopbackUrl {
  scheme: string;
  name: string;
  port: number;
  rest: string;
}

export type LoopbackResult = LoopbackUrl | { decline: string };

export type TunnelPlanResult =
  | { host: string; port: number; url: LoopbackUrl }
  | { decline: string };

export interface TerminalLike {
  address?: string | null;
  state?: string | null;
  argv?: readonly string[] | null;
  foreground?: { argv?: readonly string[] | null; name?: string | null } | null;
}

export interface SpaceLike {
  id: string;
  machine: string | null;
  named?: boolean;
  name?: string;
}

export type TunnelState = "running" | "ended" | undefined;
export type TunnelVerdict = "open" | "ended" | "wait";

// The whole URL: scheme, one of three loopback names, then an optional port and the rest. Anything
// between `//` and the name (`user@`, credentials) or after it (`localhost.evil.com`) is no match.
const LOOPBACK = /^(https?):\/\/(localhost|127\.0\.0\.1|\[::1\])(?::([^/?#]*))?([/?#].*)?$/i;
// What has no place in a URL a browser is handed: whitespace, control characters, a backslash.
// oxlint-disable-next-line no-control-regex
const ODD = /[\s\\\u0000-\u001f\u007f]/;
/** The space the tunnels of this computer go in, unless the machine's file names another. */
export const SPACE: string = DEFAULTS.tunnelSpace;
// How many local ports are tried, from the first candidate up, before giving up.
const TRIES = 20;

const portOf = (text: string | null | undefined): number | undefined =>
  /^[1-9]\d{0,4}$/.test(text ?? "") && Number(text) <= 65535 ? Number(text) : undefined;

/**
 * The parts of a `localhost` URL with an explicit port: `{scheme, name, port, rest}`, or
 * `{decline}`. With no port there is no default: a dev server prints the one it took.
 */
export function loopback(url: string | null | undefined): LoopbackResult {
  const m = typeof url === "string" && !ODD.test(url) ? LOOPBACK.exec(url) : null;
  if (!m) return { decline: "not a localhost URL" };
  const [, scheme, name, portText, rest = ""] = m;
  if (portText === undefined) return { decline: "no port" };
  const port = portOf(portText);
  if (port === undefined) return { decline: "not a port" };
  return { scheme: scheme!.toLowerCase(), name: name!.toLowerCase(), port, rest };
}

/**
 * What a click on a link needs to be reached through a tunnel: `{host, port, url}` or `{decline}`.
 * Only a URL in a terminal on another machine; `machines` is `hc machine ls --json`'s list.
 */
export function tunnelPlan(
  click: LinkClick,
  machines: readonly (MachineEntry | null | undefined)[] | null | undefined,
): TunnelPlanResult {
  const { link, source } = click;
  if (link?.kind !== "url") return { decline: "not a URL" };
  if (!source?.machine) return { decline: "a terminal on this computer" };
  const url = loopback(link.url);
  if ("decline" in url) return url;
  const host = hostOf(machines, source.machine);
  if (!host) return { decline: "no ssh name for the machine" };
  return { host, port: url.port, url };
}

/** D7's command, each value its own argument. `local` and `port` are checked numbers. */
export const tunnelArgv = (local: number, port: number, host: string): string[] => [
  "ssh",
  "-N",
  "-o",
  "ExitOnForwardFailure=yes",
  "-L",
  `${local}:localhost:${port}`,
  host,
];

export const tunnelName = (host: string, port: number): string => `tunnel ${host}:${port}`;

/**
 * The local ports to try, in order: the remote port itself, so the page keeps its address (and
 * what it stored under it), then the ones above it. A port below 1024 needs root to listen on, so
 * 80 starts at 8080 and 443 at 8443. `taken`: ports another click is bringing a tunnel up on,
 * skipped as they are not listening yet.
 */
export function localPorts(port: number, taken: ReadonlySet<number> = new Set()): number[] {
  const first = port < 1024 ? port + 8000 : port;
  const out: number[] = [];
  for (let p = first; p <= 65535 && out.length < TRIES; p++) if (!taken.has(p)) out.push(p);
  return out;
}

/** The local port of `ssh`'s argv when it is a tunnel to `host`'s `port` in D7's shape. */
function forwarded(
  argv: readonly string[] | null | undefined,
  host: string,
  port: number,
): number | undefined {
  if (!Array.isArray(argv) || argv.length !== 7) return undefined;
  const m = /^(\d+):localhost:(\d+)$/.exec(argv[5] ?? "");
  const local = portOf(m?.[1]);
  if (local === undefined || portOf(m?.[2]) !== port) return undefined;
  const want = tunnelArgv(local, port, host);
  return programOf(argv[0]) === "ssh" && argv.every((arg, i) => i === 0 || arg === want[i])
    ? local
    : undefined;
}

/**
 * The tunnel to `host`'s `port` that is up or connecting: a terminal on this computer whose
 * program is still that `ssh`. Herdr leaves a shell in a tab whose program ended, so the tab
 * living is not enough: `foreground` must still be ssh. `{address, local}` or nothing.
 */
export function liveTunnel(
  terminals: readonly (TerminalLike | null | undefined)[] | null | undefined,
  host: string,
  port: number,
): { address: string; local: number } | undefined {
  for (const t of Array.isArray(terminals) ? terminals : []) {
    if (!t || typeof t.address !== "string" || t.address.includes("/")) continue;
    if (t.state !== "live") continue;
    const local = forwarded(t.foreground?.argv, host, port);
    if (local !== undefined) return { address: t.address, local };
  }
  return undefined;
}

/**
 * How the tunnel `argv` started by a tab is doing: "running" while its ssh is the program,
 * "ended" once it is not (it failed: ssh's words stay in the tab), or nothing while Herdr has
 * not listed it yet. `ignore` holds the terminals that were there before: a failed tunnel's tab
 * keeps the same argv, and is not the one being waited for.
 */
export function tunnelState(
  terminals: readonly (TerminalLike | null | undefined)[] | null | undefined,
  argv: readonly string[],
  ignore: ReadonlySet<string> = new Set(),
): TunnelState {
  const ends = (list: readonly string[] | null | undefined): boolean =>
    Array.isArray(list) &&
    list.length >= argv.length &&
    argv.every((arg, i) => list[list.length - argv.length + i] === arg);
  const t = (Array.isArray(terminals) ? terminals : []).find(
    (x): x is TerminalLike & { address: string } =>
      Boolean(x) &&
      typeof x?.address === "string" &&
      !x.address.includes("/") &&
      !ignore.has(x.address) &&
      ends(x.argv),
  );
  if (!t) return undefined;
  const fg = t.foreground?.argv;
  const running =
    t.state === "live" &&
    Array.isArray(fg) &&
    fg.length === argv.length &&
    fg.every((arg, i) => (i === 0 ? programOf(arg) === "ssh" : arg === argv[i]));
  return running ? "running" : "ended";
}

/**
 * What to do when the tunnel's port was probed: `up` (something takes connections) and `state`
 * (`tunnelState`). "open" only when it listens and this tunnel's ssh is still running; "ended"
 * whenever its ssh has ended, listening or not (the listener is then not this tunnel's); else
 * "wait" (not up yet, or not listed yet).
 */
export function tunnelVerdict(up: boolean, state: TunnelState): TunnelVerdict {
  if (state === "ended") return "ended";
  return up === true && state === "running" ? "open" : "wait";
}

/**
 * The command that starts a tunnel: a background tab in this computer's tunnels space (`into`,
 * by name), or that space, made in the background, when there is none. Not in the clicked
 * terminal's space: that space's terminals run on the other machine, and the tunnel must listen
 * on this one.
 */
export function tunnelCall(
  spaces: readonly (SpaceLike | null | undefined)[] | null | undefined,
  argv: string[],
  name: string,
  home: string,
  into = SPACE,
): [string, Record<string, unknown>] {
  const space = (Array.isArray(spaces) ? spaces : []).find(
    (s): s is SpaceLike =>
      Boolean(s) && s!.machine === null && Boolean(s!.named) && s!.name === into,
  );
  return space
    ? ["tab.new", { space: space.id, name, folder: home, argv, focus: false }]
    : ["space.new", { name: into, machine: "", folder: home, tab: name, argv, focus: false }];
}

/** The clicked URL with this computer's end of the tunnel as its port. */
export const throughTunnel = (url: LoopbackUrl, local: number): string =>
  `${url.scheme}://${url.name}:${local}${url.rest}`;

/** The command that opens a URL: the app table's browser. Nothing when none is installed. */
export function browserArgv(
  apps: readonly App[],
  installed: Installed,
  url: string,
): string[] | undefined {
  const pick = preferred(choices(apps, installed, { kind: "url", url }));
  return pick?.argv;
}
