// Where Herdr runs, for what differs on Windows; `platform.ts` holds the rules.
import { exec, settings, window, type ExecResult } from "herdr";

/** Whether Herdr's window is on Windows, wherever "this computer" is. */
export const windowsWindow = (): boolean => window()?.platform === "windows";

/** Whether Herdr's window is on macOS. */
export const macosWindow = (): boolean => window()?.platform === "macos";

/**
 * Whether "this computer" is Windows itself, not a distribution Herdr was told to run in. There
 * `sh` is missing and `wt` is Windows Terminal, so neither may be started.
 */
export const windowsHere = (): boolean =>
  windowsWindow() && !(settings() as { wsl?: unknown } | null)?.wsl;

/** A program of Windows itself: a distribution may not have Windows' folders on its `PATH`. */
const ofWindows = (path: string): string =>
  windowsHere() ? (path.split("/").pop() ?? path) : `/mnt/c/Windows/${path}`;

/**
 * Opens a URL with the program Windows has for it, as one argument that no shell reads. Herdr's
 * own `open_url` takes http and https only; a caller makes the URL itself (`codeUrl`).
 */
export const openUrl = (url: string): Promise<ExecResult> =>
  exec(ofWindows("System32/rundll32.exe"), ["url.dll,FileProtocolHandler", url], {
    timeout: 5000,
  });

/** Shows a folder in Explorer, which exits with 1 when all went well. */
export const explore = (path: string): Promise<ExecResult> =>
  exec(ofWindows("explorer.exe"), [path], { timeout: 15000 });

/** Runs a PowerShell script here, its output read as UTF-8. */
export const powershell = (
  script: string,
  options?: { cwd?: string; on?: string | null; timeout?: number },
): Promise<ExecResult> =>
  exec(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); ${script}`,
    ],
    options,
  );
