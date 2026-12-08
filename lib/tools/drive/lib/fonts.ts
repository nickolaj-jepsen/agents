/**
 * tui-test's PNG screenshots need outline fonts it can find itself: it scans
 * `~/.local/share/fonts` and a few `/usr` paths, none of which exist on NixOS. So
 * this lays a folder of links to the fonts fontconfig knows and hands that out as
 * `HOME` to the daemon and test worker when they start, never switching it during capture.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const FONT_FAMILIES =
  "Hack Nerd Font Mono,DejaVu Sans Mono,DejaVu Sans,Noto Sans CJK JP,Unifont,Unifont Upper";

const WANTED = [
  "Hack Nerd Font Mono",
  "DejaVu Sans Mono",
  "DejaVu Sans",
  "Noto Sans CJK JP",
  "Unifont",
  // Beyond the basic plane, for the emoji DejaVu lacks, such as U+1F642.
  "Unifont Upper",
];

// The test worker's HOME is for rasterization only; spawned agents still need their real home.
export const realHome = process.env.DRIVE_TEST_REAL_HOME ?? homedir();

const cacheRoot = () =>
  join(process.env.XDG_CACHE_HOME ?? join(realHome, ".cache"), "agent-tools-e2e");

let fontHome: string | undefined;

/** The outline font files fontconfig knows for a family, one path each. */
function fcList(family: string): string[] {
  try {
    const out = execFileSync("fc-list", [family, "file"], { encoding: "utf8" });
    return out.split("\n").map((line) => line.split(":")[0]?.trim() ?? "");
  } catch {
    return [];
  }
}

/** Whether every font link of a home still reaches its file; Nix garbage collection cuts them. */
function intact(home: string): boolean {
  const dir = join(home, ".local", "share", "fonts");
  try {
    const names = readdirSync(dir);
    return names.length > 0 && names.every((name) => existsSync(join(dir, name)));
  } catch {
    return false;
  }
}

/** A `HOME` whose `.local/share/fonts` holds the wanted fonts; undefined when fontconfig has none. */
export function fakeFontHome(): string | undefined {
  return (fontHome ??= layFontHome(cacheRoot(), fcList));
}

/** The home under `root`, laid if it is missing or holds a link to a font that is gone. */
export function layFontHome(root: string, list: (family: string) => string[]): string | undefined {
  // The name changes with the list above, so a home laid for an older list is not taken for this
  // one. A home is published whole: one a writer left half-filled is never used.
  const home = join(root, "fonthome-v3");
  if (intact(home)) return home;
  mkdirSync(root, { recursive: true });
  const stage = mkdtempSync(join(root, "fonts-"));
  try {
    const dir = join(stage, ".local", "share", "fonts");
    mkdirSync(dir, { recursive: true });
    for (const family of WANTED) {
      for (const file of list(family)) {
        // Collections and bitmap-only formats aside, link every outline file.
        if (!file || !/\.(ttf|otf|ttc)$/i.test(file)) continue;
        const target = join(dir, file.split("/").pop() ?? "");
        if (!existsSync(target)) symlinkSync(file, target);
      }
    }
    if (readdirSync(dir).length === 0) return undefined;
    // A stale home is moved aside first (rename cannot replace a full folder). Whoever loses a race
    // for the name finds the winner's intact home and uses that.
    if (existsSync(home) && !intact(home)) {
      try {
        const old = mkdtempSync(join(root, "stale-"));
        renameSync(home, join(old, "home"));
        rmSync(old, { recursive: true, force: true });
      } catch {
        // Another process moved it first.
      }
    }
    try {
      renameSync(stage, home);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST" && code !== "ENOTEMPTY") throw error;
    }
    return home;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
