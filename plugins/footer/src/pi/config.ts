/**
 * The configuration the host supplies, if it supplies one: `$PI_FOOTER_CONFIG` names a JSON file
 * with the person's roles, watched providers, router models and short model names. The palette
 * itself stays pi's own theme, and no preferred model is chosen here — which model answers is pi's
 * setting. Reading it at the boundary is what keeps a typo a notification rather than a broken
 * row: what does not parse falls back to the neutral value.
 *
 * The line was `plugins/prompt-frame`'s footer, then named `chrome`, before it moved here, so `$PI_CHROME_CONFIG` is still read
 * when `$PI_FOOTER_CONFIG` is not set: a machine that names the old variable keeps the row it had.
 * A session that sets neither gets the neutral row, so the plugin is installable with no
 * configuration at all.
 */
import { readFileSync } from "node:fs";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  CONFIG_ENV,
  configFile,
  NEUTRAL,
  readConfig,
  type ConfigProblem,
  type FooterConfig,
} from "../lib/config.ts";

export type LoadedConfig = {
  config: FooterConfig;
  problems: ConfigProblem[];
  /** The file the configuration was read from, when there was one. */
  source?: string;
  /** The variable that named it, so a report points at the one the machine actually sets. */
  variable?: string;
};

/** The host's configuration, or the neutral one: a file that cannot be read is a problem, not a throw. */
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): LoadedConfig => {
  const named = configFile(env);
  if (!named) return { config: NEUTRAL, problems: [] };
  const { variable, file } = named;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    return {
      config: NEUTRAL,
      problems: [{ where: "", problem: `cannot be read: ${(error as Error).message}` }],
      source: file,
      variable,
    };
  }
  return { ...readConfig(text), source: file, variable };
};

/** Says what of the host's configuration the row refused, and what it used instead. */
export const reportConfig = (ctx: ExtensionContext, loaded: LoadedConfig): void => {
  for (const { where, problem } of loaded.problems)
    ctx.ui.notify(
      `footer: ${loaded.source ?? loaded.variable ?? CONFIG_ENV}${where ? ` ${where}:` : ""} ${problem}`,
      "warning",
    );
};
