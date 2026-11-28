/**
 * Reading a checkout once, for a line that is drawn and gone: `git status --porcelain=v2` and the
 * files git leaves under its dir while it is in the middle of something. A command that runs on a
 * session's own schedule can wait for neither a slow repository nor a missing `git`, so both reads
 * are bounded, and a failure is an answer — no branch, no marks — rather than an error the caller
 * has to catch. What the answer *means* is the shared library's (`@agents/status/git.ts`); this is
 * only the filesystem and the subprocess beneath it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { detectOperation, parseStatus, type GitFiles, type GitState } from "@agents/status/git.ts";

/** Milliseconds a read may take before the line is drawn without it. */
export const READ_TIMEOUT_MS = 1500;

// Porcelain lists every changed path; a big dirty tree outgrows 1 MiB.
const MAX_BUFFER = 32 << 20;

/** The repository's own files, as a host can reach them. */
const files: GitFiles = {
  exists: (path) => existsSync(path),
  read: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "";
    }
  },
};

/** `git -C cwd <args>`'s stdout, or null when git could not answer in time. */
const git = (cwd: string, args: string[]): string | null => {
  try {
    return execFileSync("git", ["--no-optional-locks", "-C", cwd, ...args], {
      timeout: READ_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER,
      // Nothing of git's own may reach the person's terminal: the status line is one line.
      stdio: ["ignore", "pipe", "ignore"],
    }).toString();
  } catch {
    return null;
  }
};

/**
 * The checkout's branch, marks and operation; null for a folder that is no repository, or one git
 * could not read before the timeout.
 */
export const readGitState = (cwd: string): GitState | null => {
  const status = git(cwd, ["status", "--porcelain=v2", "--branch"]);
  if (status === null || status.trim() === "") return null;
  const paths = git(cwd, ["rev-parse", "--absolute-git-dir"]);
  const gitDir = paths?.split("\n")[0]?.trim();
  return parseStatus(status, gitDir ? detectOperation(files, gitDir) : undefined);
};
