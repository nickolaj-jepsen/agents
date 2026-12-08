/** The stand-in extensions and programs several packages' scenarios load, in `assets/`. */
import { join } from "node:path";

/**
 * A file of `assets/`, for a scenario's `start.args` (`["-e", assetPath("invoke-action.ts")]`, or
 * `--extension` for Claude), so no scenario writes out a path to this checkout.
 */
export const assetPath = (name: string) => join(import.meta.dirname, "..", "assets", name);
