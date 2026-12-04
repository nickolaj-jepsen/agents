/**
 * The Claude Code this repo pins (`flake.lock`'s nixpkgs, or the release manifest `flake.nix` lays
 * over it; `CLAUDE_BIN` in `nix develop .#full`): the only version the mods are tested on, so every
 * mod's manifest asks for it or later (`engines["claude-code"]`, written by `build.ts`).
 * `engine.spec.ts` fails when the pin moves without it.
 */
export const CLAUDE_CODE = "2.1.335";

/** The `engines` a mod's `plugin.json` carries: install and update pick the newest tag that fits. */
export const engines = { "claude-code": `>=${CLAUDE_CODE}` };
