// Generated from packages/runtime/launch/src/load.ts by apps/herdr-ui/scripts/notes-core.js, with its types stripped:
// that file is the one copy of this logic, and the specs fail when this is out of date.
// Run `pnpm turbo run notes-core --filter=@nickolaj-jepsen/herdr-ui`; don't edit this.
/**
 * The apps of `open.json`, loaded: the file, then one probe of what the session has, then each
 * installed app's `ready` check. Pure: a harness runs the probe and the checks, so the order and
 * how long each step gets are here, and a menu and a hand-off see the same apps.
 */
import { probeArgv, readyChecks, readConfig, readProbe } from "./launch.js";

/** A command run to its end: as much of what it printed and how it ended as loading asks for. */

/** What loading asks of a harness: the probe and the readiness checks, and the person's file. */

/** How long each step may take: the probe, then an app's readiness check. */

/**
 * The times of a caller that names none: a probe of the session's `PATH`, and a check that asks a
 * program one question about itself, so it should be quick.
 */
export const LOAD_TIMES = { probeMs: 3000, readyMs: 1500 };

/** The apps on offer, and which of them are installed and set up. */

/**
 * Reads `open.json`, asks the session which of the apps' commands and paths exist, and asks each
 * installed app that carries a `ready` check whether it is set up.
 * @param times How long the probe and each check may take; `LOAD_TIMES` for the steps it leaves out.
 * @returns The config, and what is installed: an app whose check failed, or ran out of time, is in
 * `installed.unready` and the rest of the table is left as it was.
 */
export async function loadApps(host, times = {}) {
  const { text, platform } = await host.config();
  const config = readConfig(text, platform);
  const probe = await host.run(probeArgv(config.apps), times.probeMs ?? LOAD_TIMES.probeMs);
  const found = readProbe(probe?.stdout ?? "");
  // An app that is installed but says it is not set up (no terminal chosen) is passed over.
  const checks = readyChecks(config.apps, found);
  const ran = await Promise.all(
    checks.map((check) => host.run(check.argv, times.readyMs ?? LOAD_TIMES.readyMs)),
  );
  const unready = new Set(checks.filter((_, i) => ran[i]?.exitCode !== 0).map((check) => check.id));
  return { config, installed: unready.size ? { ...found, unready } : found };
}
