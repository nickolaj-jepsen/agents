// Cross-platform environment probes shared across mods (`machine-load`, `open-in/link`, `workqueue`).
import { exec, home } from "herdr";
import { windowsHere } from "./windows.ts";

/** Reads `$XDG_CONFIG_HOME` on POSIX hosts (or `undefined` on Windows / if unset). */
export async function xdgConfigHome(): Promise<string | undefined> {
  if (windowsHere()) return undefined;
  const r = await exec("sh", ["-c", 'printf "%s\\n" "${XDG_CONFIG_HOME-}"']).catch(() => undefined);
  return r?.stdout.trim() || undefined;
}

/** Resolves `$HOME` on `on` (or this machine's `home()` when `on` is null/undefined). */
export async function homeFolder(
  on: string | null | undefined,
  cache?: Record<string, string>,
): Promise<string> {
  if (!on) return home();
  const cached = cache?.[on];
  if (cached) return cached;
  const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on });
  if (r.code !== 0 || !r.stdout) {
    const detail = (r.stderr || r.stdout || `Asking ${on} failed`).trim().split("\n").pop();
    throw new Error(detail);
  }
  if (cache) cache[on] = r.stdout;
  return r.stdout;
}
