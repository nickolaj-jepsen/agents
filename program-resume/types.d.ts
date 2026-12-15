// The mod's state contract. Claude Code wants it self-contained, so it restates the shapes
// `lib/plan.ts`, `lib/host.ts` and `lib/report.ts` own; the module assigns their values to these,
// so `tsc` flags a drift.

/** What the process is, learned once: it does not change while Claude Code runs. */
export type Memo = {
  /**
   * The terminal's token, taken out of the environment so nothing Claude Code starts inherits it.
   * Kept in memory only: here it outlives a reload of the module, which a variable does not.
   */
  token: string | null;
  /** Why the token is still in the environment, when Claude Code held the write that unsets it. */
  exposed: string | null;
  /**
   * `CLAUDE_PROGRAM_RESUME_ARGV` as a launcher set it, taken out of the environment too: it is
   * about this process, and a Claude Code started further down would report it as its own.
   */
  stated: string | null;
  /** Why nothing is ever reported from this process, when that is so. */
  silent: string | null;
  /** Claude Code's pid: the owner of the record. */
  pid: number | null;
  /** The command Claude Code was started with, as typed, or why it cannot be known. */
  launch: { launch: string[] } | { refused: string };
  /** The directory Claude Code was started in. */
  startDir: string;
};

/** The conversation, and what the terminal was last told about it. */
export type Live = {
  session: { id: string; cwd: string; transcript?: string; hasMessages: boolean } | null;
  /** The command the terminal holds, as far as the mod knows: the last one written and not cleared. */
  sent: { argv: string[]; cwd?: string } | null;
  /** Why the last report could not be written. */
  failed: string | null;
};

declare module "claude-code" {
  interface PluginState {
    "program-resume": {
      memo: Memo | null;
      live: Live | null;
    };
  }
}
