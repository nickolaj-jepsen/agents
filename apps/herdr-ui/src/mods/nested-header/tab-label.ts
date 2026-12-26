// Same as the agents list: drops a status glyph, keeps a leading bracket or quote.
export const clean = (s: string | null | undefined): string =>
  (s ?? "")
    .replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "")
    .replace(/^\[ [!.] \] /, "")
    .trim();

export interface TabLike {
  name: string;
  named?: boolean;
}

export interface LeadLike {
  title?: string | null;
  terminal?: string | null;
  app?: string | null;
  report?: { app?: string | null; msg?: string | null } | null;
  program?: { name?: string | null; key?: string | null; agent?: boolean } | null;
}

// A tab Herdr named (unnamed, or after its program) follows its agent's live title; a name the
// person gave stays.
export function label(tab: TabLike, lead: LeadLike | undefined): string {
  const prog = lead?.program?.name ?? undefined;
  const base = tab.named ? tab.name : (prog ?? "Terminal");
  if (!lead?.program?.agent) return base;
  const rawLive = clean(lead.title)
    .replace(/\s·\s[~/]\S*$/, "")
    .trim();
  const isAgy = (lead.report?.app ?? lead.app ?? lead.program.key) === "antigravity";
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling =
    Boolean(rawLive) &&
    rawLive !== lead.terminal &&
    rawLive !== prog &&
    !path &&
    !rawLive.includes("@") &&
    rawLive.toLowerCase() !== lead.program.key &&
    !(isAgy && /^agy…?$|^antigravity$/i.test(rawLive));
  const preferred = telling ? rawLive : isAgy ? clean(lead.report?.msg) : "";
  return (tab.name === prog || !tab.named) && preferred ? preferred : base;
}
