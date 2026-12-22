// The mod's state contract, which holds nothing of its own: the notices it reads from the plugins
// that publish one, each declared by its owner in the same words. Claude Code wants it
// self-contained: the build writes the type this file imports into `dist/types.d.ts` ahead of it
// (tools/build/contract.ts).
import type { FooterNotice } from "../../../../packages/runtime/status/src/notice.ts";

declare module "claude-code" {
  interface PluginState {
    docfix: { footer: FooterNotice | null };
    spellfix: { footer: FooterNotice | null };
    notes: { footer: FooterNotice | null };
  }
}
