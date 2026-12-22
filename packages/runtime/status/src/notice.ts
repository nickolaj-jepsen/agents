/**
 * What another plugin has to say in the footer's row: `docs 3`, `2 fixes ready`. In Claude Code the
 * plugin publishes it as its own `footer` value in `$.state`, null while it has nothing to say, and
 * goes on drawing its row above the prompt. The footer (`plugins/footer`) reads the value, draws it
 * as a control and leaves that row out while it does, so without the footer, or on a surface or a
 * width where it has no room, the row above the prompt stands. The two meet only here.
 */
import { sanitizeLabel } from "./format.ts";
import type { Part } from "./line.ts";

/** The colour a notice wears, which is its band's. */
export type FooterNoticeRole = "dim" | "success" | "warning" | "error";

/** One notice: a few words, with no plugin's name before them. */
export type FooterNotice = { text: string; role: FooterNoticeRole };

/** The plugin that draws the notices, as a press on one names it. */
export const FOOTER_PLUGIN = "footer";

/**
 * The control `plugin`'s notice is, by the key the footer draws it under. That plugin answers a
 * press on it (`ui.press`, matched to `FOOTER_PLUGIN`), so nothing is queued as a command.
 */
export const noticeHit = (plugin: string): string => `notice:${plugin}`;

const ROLES: readonly unknown[] = ["dim", "success", "warning", "error"];

/** The part a published value draws; none for null, no words, or a shape this does not know. */
export function noticePart(plugin: string, value: unknown): Part | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { text, role } = value as Partial<Record<keyof FooterNotice, unknown>>;
  const words = typeof text === "string" ? sanitizeLabel(text) : "";
  if (!words) return undefined;
  const id = noticeHit(plugin);
  return {
    id,
    text: words,
    role: ROLES.includes(role) ? (role as FooterNoticeRole) : "dim",
    action: id,
  };
}
