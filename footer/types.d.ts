// The types src/claude/types.d.ts imports, and what they reach: written by the build from the plugin's own files.
/** The colour a notice wears, which is its band's. */
export type FooterNoticeRole = "dim" | "success" | "warning" | "error";
/** One notice: a few words, with no plugin's name before them. */
export type FooterNotice = {
  text: string;
  role: FooterNoticeRole;
};

// src/claude/types.d.ts, less its imports.
// The mod's state contract, which holds nothing of its own: the notices it reads from the plugins
// that publish one, each declared by its owner in the same words. Claude Code wants it
// self-contained: the build writes the type this file imports into `dist/types.d.ts` ahead of it
// (tools/build/contract.ts).

declare module "claude-code" {
  interface PluginState {
    docfix: { footer: FooterNotice | null };
    spellfix: { footer: FooterNotice | null };
    notes: { footer: FooterNotice | null };
  }
}
