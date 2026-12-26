import { clean } from "./child-row.ts";

export interface AgentNameInput {
  title?: string | null;
  app?: string | null;
  program?: { name?: string | null } | null;
  report?: { app?: string | null; msg?: string | null } | null;
}

const isAgy = (agent: AgentNameInput | null | undefined): boolean =>
  (agent?.report?.app ?? agent?.app) === "antigravity";

/** An agent's session name, from its terminal title, or "" when the title is not one:
 *  its program's own name ("Claude Code"), a folder (Pi's "~/dev/x · 2m", "π - x"),
 *  or Antigravity's shell wrapper ("agy… · ~/d/agents", falling back to `report.msg`). */
export function agentName(agent: AgentNameInput | null | undefined): string {
  const title = clean(agent?.title);
  const pi = /^π - (.+) - [^-]+$/.exec(title);
  if (pi?.[1]) return pi[1].trim();
  const stripped = title.replace(/\s·\s[~/]\S*$/, "").trim();
  const name = stripped.replace(/^[^\p{L}\p{N}]+/u, "");
  const generic =
    !stripped ||
    /^[~/]|^π - /.test(stripped) ||
    name === agent?.program?.name ||
    name === agent?.app ||
    (isAgy(agent) && /^agy…?$|^antigravity$/i.test(name));
  if (!generic) return name;
  return isAgy(agent) ? clean(agent?.report?.msg) : "";
}
