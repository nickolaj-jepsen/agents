// What differs when Herdr's window is on Windows: how a path is cut, which machines are WSL
// distributions, and how a file is handed to a Windows program. Pure, so the specs run it without
// Herdr; `windows.ts` asks Herdr where it runs.

const WINDOWS = /^(?:[A-Za-z]:(?:[\\/]|$)|\\\\)/;

/** Whether a path is a Windows one. On any other a backslash is a plain letter of a name. */
export const isWindowsPath = (path: unknown): path is string =>
  typeof path === "string" && WINDOWS.test(path);

/** A Windows path with the slashes git prints; any other path as it is. */
export const slashed = (path: string): string =>
  isWindowsPath(path) ? path.replace(/\\/g, "/") : path;

const trimmed = (path: string | null | undefined): string =>
  slashed(path ?? "").replace(/\/+$/, "");

/** A path's last part. */
export const baseOf = (path: string | null | undefined): string =>
  trimmed(path).split("/").pop() ?? "";

/** The folder a path is in, as it is written. */
export const dirOf = (path: string): string => path.slice(0, trimmed(path).lastIndexOf("/"));

/** Whether `path` is `folder` or below it. Windows compares names without their case. */
export function within(
  path: string | null | undefined,
  folder: string | null | undefined,
): boolean {
  if (!path || !folder) return false;
  const fold = isWindowsPath(folder) ? (p: string) => trimmed(p).toLowerCase() : trimmed;
  const [p, f] = [fold(path), fold(folder)];
  return p === f || p.startsWith(`${f}/`);
}

/** `path` with `~` for the home folder; a folder that only starts like it is left alone. */
export const tilde = (path: string, home: string | null | undefined): string =>
  within(path, home) ? `~${trimmed(path).slice(trimmed(home).length)}` : path;

/** `path` with `~` for whatever home folder it is in, on a machine whose own is not known. */
export const shortHome = (path: string): string =>
  slashed(path).replace(/^(?:\/home|\/Users|[A-Za-z]:\/Users)\/[^/]+(?=\/|$)/, "~");

/** A program's name from its argv: no folder, and no `.exe`. */
export const programOf = (arg: unknown): string => baseOf(String(arg)).replace(/\.exe$/i, "");

// ---- WSL ----

export interface MachineLike {
  name?: string;
  via?: boolean;
  target?: unknown;
}

/** What WSL lets a distribution be called; nothing in it needs quoting. */
const DISTRO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** The way into a distribution that `hc machine add --via` is given. */
const VIA =
  /^(?:"[^"]*[\\/]wsl(?:\.exe)?"|(?:\S*[\\/])?wsl(?:\.exe)?)\s+(?:-d|--distribution)\s+"?([A-Za-z0-9._-]+)"?(?:\s|$)/i;

/** The WSL distribution a machine of `hc machine ls --json` is; nothing for any other machine. */
export function distroOf(machine: MachineLike | null | undefined): string | undefined {
  if (!machine?.via || typeof machine.target !== "string") return undefined;
  const name = VIA.exec(machine.target)?.[1];
  return name && DISTRO.test(name) ? name : undefined;
}

/** The distributions `wsl.exe --list --quiet` names, without Docker's own, which hold no work. */
export const distrosIn = (text: unknown): string[] =>
  String(text ?? "")
    .replace(/[\0\uFEFF]/g, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((name) => DISTRO.test(name) && !/^docker-desktop/i.test(name));

/** The distributions that are no machine yet. */
export function newDistros(
  text: unknown,
  machines: readonly MachineLike[] | null | undefined,
): string[] {
  const added = new Set(
    (machines ?? []).map((m) => distroOf(m)?.toLowerCase()).filter((s): s is string => Boolean(s)),
  );
  return distrosIn(text).filter((name) => !added.has(name.toLowerCase()));
}

/** `hc`'s arguments that add a distribution, called `wsl`, or `wsl-<name>` when that is taken. */
export function addDistro(
  distro: string,
  machines: readonly MachineLike[] | null | undefined,
): string[] {
  const taken = new Set((machines ?? []).map((m) => m.name));
  const name = taken.has("wsl") ? `wsl-${distro.toLowerCase()}` : "wsl";
  return ["machine", "add", "--json", "--via", `wsl.exe -d ${distro} -e sh -c`, "--name", name];
}

// ---- handing a file to Windows ----

/** A path as a URL holds it, a drive's colon kept. */
const encoded = (path: string): string =>
  slashed(path)
    .split("/")
    .map((part, i) => (i === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)))
    .join("/");

export interface CodeUrlTarget {
  path: string;
  distro?: string;
  host?: string;
  line?: number;
  folder?: boolean;
}

/**
 * The `vscode:` URL of a file or folder: in a distribution, on an ssh host, or on this computer.
 * A URL rather than `code`, which is a `.cmd` on Windows: its arguments would go through cmd.exe.
 * VS Code takes a remote path with no line for a folder, so a file always has one.
 */
export function codeUrl({ path, distro, host, line, folder = false }: CodeUrlTarget): string {
  const where = distro ? `wsl+${distro}` : host ? `ssh-remote+${host}` : null;
  const at = folder ? "" : `:${line ?? 1}`;
  return where
    ? `vscode://vscode-remote/${where}${encoded(path)}${at}`
    : `vscode://file/${encoded(path)}${at}`;
}

/** The path Explorer opens a folder by: a distribution's through its share. */
export const explorerPath = (path: string, distro?: string): string =>
  (distro ? `\\\\wsl.localhost\\${distro}${path}` : path).replace(/\//g, "\\");
