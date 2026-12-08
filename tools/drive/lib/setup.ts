/** The environment a session starts in: what the runner adds to a scenario's fixture (`@agents/testkit/setup.ts`). */
import { RUN_DIR } from "@agents/testkit/setup.ts";

export {
  configHome,
  FIXTURE_GIT_ENV,
  RUN_DIR,
  runEnv,
  setupContext,
  type SetupContext,
} from "@agents/testkit/setup.ts";

/**
 * The machine's own settings for the plugins: the footer's document (`CLAUDE_FOOTER_CONFIG`,
 * `CLAUDE_FOOTER_POLL_MS`), spellfix's hunspell and model, exa's key file. A shell that has them
 * set would put a profile badge or a key in a snapshot, which turbo's filtered environment hides.
 */
const MACHINE_CONFIG = /^(CLAUDE_FOOTER_|PI_SPELLFIX_|PI_EXA_)/;

/**
 * The names a session must not inherit from this process: its machine settings, but not one a
 * scenario sets itself in `start.env` (`explicit`), which must still reach it.
 */
export const machineConfigUnset = (
  explicit: Record<string, string> | undefined,
  parent: NodeJS.ProcessEnv = process.env,
) => Object.keys(parent).filter((name) => MACHINE_CONFIG.test(name) && !(name in (explicit ?? {})));

/**
 * A scenario's `start.env` for one run: `{run}` in a value is the run's folder, so a scenario can
 * keep what a plugin writes inside it (`XDG_DATA_HOME: "{run}/data"`).
 */
export const startEnv = (env: Record<string, string> | undefined, runDir: string) =>
  Object.fromEntries(
    Object.entries(env ?? {}).map(([name, value]) => [name, value.replaceAll(RUN_DIR, runDir)]),
  );
