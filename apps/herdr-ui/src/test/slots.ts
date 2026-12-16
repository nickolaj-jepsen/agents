// How many test instances (a sway and a Herdr each) run at once on this machine, across vitest's
// workers, turbo's other packages and other checkouts: a slot is a folder made under the user's
// runtime folder, which `mkdir` gives to one process only. A slot whose process is gone is taken
// over. `HERDR_INSTANCES` sets the number; by default a third of the cores, at least two.
import { cpus, tmpdir } from "node:os";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), "herdr-instance-slots");

/** The slots there are: `HERDR_INSTANCES`, else a third of the cores, at least two. */
export const SLOTS =
  Number(process.env.HERDR_INSTANCES) > 0
    ? Number(process.env.HERDR_INSTANCES)
    : Math.max(2, Math.floor(cpus().length / 3));

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** Takes slot `i` if it is free, or held by a process that is gone; its release, or null. */
function take(i: number): (() => void) | null {
  const dir = join(root, String(i));
  try {
    mkdirSync(dir);
  } catch {
    let owner = NaN;
    try {
      owner = Number(readFileSync(join(dir, "pid"), "utf8"));
    } catch {
      // Being taken right now, or its owner died between the two steps: old enough means the latter.
      try {
        if (Date.now() - statSync(dir).mtimeMs < 10_000) return null;
      } catch {
        return null;
      }
    }
    if (owner && alive(owner)) return null;
    // One process wins the rename; the others find the slot taken on their next look.
    const gone = `${dir}.gone-${process.pid}-${Date.now()}`;
    try {
      renameSync(dir, gone);
    } catch {
      return null;
    }
    rmSync(gone, { recursive: true, force: true });
    return null;
  }
  writeFileSync(join(dir, "pid"), String(process.pid));
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    rmSync(dir, { recursive: true, force: true });
  };
}

/** Waits for a free slot, up to `ms`; its release. */
export async function takeSlot(ms = 15 * 60_000): Promise<() => void> {
  mkdirSync(root, { recursive: true });
  const end = Date.now() + ms;
  for (;;) {
    for (let i = 0; i < SLOTS; i++) {
      const release = take(i);
      if (release) return release;
    }
    if (Date.now() > end) throw new Error(`no test instance slot came free in ${ms / 1000} s`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
