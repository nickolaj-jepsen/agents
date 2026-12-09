/**
 * Where the monitor program is: the script each child agent's read-only terminal runs with node.
 * It sits beside this file in the sources and beside the extension's bundle in a build
 * (`dist/pi/monitor.program.mjs`, which `tools/build/build.ts` bundles alone), so one relative
 * path finds it in both.
 */
import { fileURLToPath } from "node:url";

export const MONITOR_PROGRAM = fileURLToPath(new URL("./monitor.program.mjs", import.meta.url));
