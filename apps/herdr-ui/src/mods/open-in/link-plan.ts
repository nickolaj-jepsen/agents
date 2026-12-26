// What a Ctrl-click on a file link opens, and how. Pure: `link.ts` asks Herdr and runs the result.
// The link's text is whatever a program printed, so it only ever becomes one argument of a
// command the app table names: never a shell string, and never first (an option) in its argument.

import { choices, preferred, type App, type Installed } from "@agents/launch/apps.ts";

export interface LinkFile {
  kind: "file";
  raw?: string | null;
  path?: string | null;
  line?: number | string | null;
}

export interface LinkUrl {
  kind: "url";
  raw?: string | null;
  url?: string | null;
}

export interface LinkSource {
  terminal?: string | null;
  machine?: string | null;
  cwd?: string | null;
  pane?: string | null;
  tab?: string | null;
  space?: string | null;
}

export interface LinkClick {
  link: LinkFile | LinkUrl;
  source: LinkSource;
}

export interface MachineEntry {
  name?: string;
  host?: string | null;
  target?: string | null;
  transport?: { kind?: string; distro?: string } | null;
}

export type TargetResult =
  | { file: string; line: number | undefined; remote: boolean }
  | { decline: string };

export type OpenArgvResult = { argv: string[]; cwd?: string } | { decline: string };

export interface OpenArgvOptions {
  host?: string;
  isDir?: boolean;
}

// What Herdr's own opener keeps: pictures and PDFs open better there than in an editor.
const KEPT = /\.(?:png|jpe?g|gif|webp|bmp|ico|svg|avif|heic|tiff?|pdf)$/i;
// Control characters (a newline among them) and a NUL have no place in a path an editor is given.
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const MAX_LINE = 10_000_000;

const line = (text: string | null | undefined): number | undefined => {
  const n = /^[1-9]\d{0,7}$/.test(text ?? "") ? Number(text) : undefined;
  return n !== undefined && n <= MAX_LINE ? n : undefined;
};

/** An absolute path, from the one printed and the terminal's folder; nothing when neither is. */
const absolute = (path: string, cwd: string | null | undefined): string | undefined => {
  if (path.startsWith("/")) return path;
  return cwd?.startsWith("/") && path ? `${cwd.replace(/\/+$/, "")}/${path}` : undefined;
};

/**
 * The file a remote link names: a `file:` URI, or a path with its line. Herdr's own parse of a
 * plain suffix (`link.line`: `:5`, `:5-12`, `#L5`) wins, and that suffix is cut from the text;
 * with no `link.line`, a `:line` suffix of the text is the fallback.
 */
function remoteFile(link: LinkFile): { path: string; line?: number } | undefined {
  const raw = link.raw ?? "";
  if (/^file:/i.test(raw)) {
    try {
      const url = new URL(raw);
      return { path: decodeURIComponent(url.pathname) };
    } catch {
      return undefined;
    }
  }
  const given = line(String(link.line ?? ""));
  if (given !== undefined) {
    const cut = raw.replace(/(?::\d+(?:-\d+)?(?::\d+)?|#L\d+(?:-L?\d+)?(?::\d+)?)$/, "");
    return { path: cut, line: given };
  }
  const m = /^(.+?):(\d+)(?::\d+)?$/.exec(raw);
  return m ? { path: m[1]!, line: line(m[2]) } : { path: raw };
}

/** The ssh name of a machine, from `hc machine ls --json`'s list; nothing when it is not one. */
export function hostOf(
  machines: readonly (MachineEntry | null | undefined)[] | null | undefined,
  name: string | null | undefined,
): string | undefined {
  if (!Array.isArray(machines)) return undefined;
  const m = machines.find((x) => x && typeof x === "object" && x.name === name);
  const host = m?.host ?? m?.target ?? name;
  return typeof host === "string" && /^[A-Za-z0-9][A-Za-z0-9._@:[\]-]*$/.test(host)
    ? host
    : undefined;
}

/**
 * The file a click names, or why not: `{file, line, remote}` or `{decline}`.
 * `isDir` is what a stat of that file said; a trailing slash says it too.
 */
export function target(click: LinkClick, isDir = false): TargetResult {
  const { link, source } = click;
  if (link.kind !== "file") return { decline: "not a file" };
  const remote = Boolean(source.machine);
  const named = remote ? remoteFile(link) : { path: link.path ?? undefined, line: link.line };
  if (!named?.path) return { decline: "no path" };
  const file = absolute(named.path, source.cwd);
  if (!file || CONTROL.test(file)) return { decline: "no usable path" };
  // Zed gets `ssh://host<path>` unencoded: a character a URL parser reads (`#`, `?`, `%`) could
  // make it open another file than the one shown.
  if (remote && /[#?%]/.test(file)) return { decline: "a path a URL would read differently" };
  if (KEPT.test(file)) return { decline: "kept for Herdr's opener" };
  if (isDir || file.endsWith("/")) return { decline: "a folder" };
  const n = remote ? (named.line as number | undefined) : line(String(named.line ?? ""));
  return { file, line: n, remote };
}

/**
 * The command that opens a click, started in `cwd`: from the app table, the app it picks for a
 * file, or Zed over ssh for a file on another machine. `{decline}` leaves the click to Herdr.
 */
export function openArgv(
  click: LinkClick,
  apps: readonly App[],
  installed: Installed,
  options: OpenArgvOptions = {},
): OpenArgvResult {
  const { host, isDir = false } = options;
  const t = target(click, isDir);
  if ("decline" in t) return t;
  if (t.remote) {
    if (!host) return { decline: "no ssh name for the machine" };
    const zed = apps.filter((app) => app.id === "zed");
    const offered = choices(zed, installed, {
      kind: "file",
      file: `ssh://${host}${t.file}`,
      line: t.line,
      dir: "/",
    });
    const pick = preferred(offered);
    return pick?.argv ? { argv: pick.argv, cwd: pick.cwd } : { decline: "Zed is not installed" };
  }
  const pick = preferred(choices(apps, installed, { kind: "file", file: t.file, line: t.line }));
  return pick?.argv ? { argv: pick.argv, cwd: pick.cwd } : { decline: "no app takes a file" };
}
