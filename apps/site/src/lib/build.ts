/**
 * The commit the site is built from, for the footer. Read from git when a page renders; a build with
 * no repository around it (an unpacked source tree) has none, and the footer leaves it out.
 */
import { execFileSync } from "node:child_process";

function git(...args: string[]): string {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

const sha = git("rev-parse", "HEAD");

/** The commit, whole and short, and the day it was made (`YYYY-MM-DD`); undefined without git. */
export const BUILT_FROM = sha
  ? { sha, short: sha.slice(0, 7), date: git("log", "-1", "--format=%cs") }
  : undefined;
