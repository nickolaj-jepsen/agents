/**
 * The pi half of docfix: the tool, the /docfix panel, the footer count and the read reminder.
 * What a call does to the queue is the core's (`../core/docfix.ts`), the one Claude Code's mod runs.
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  applyPrompt,
  dismiss,
  KINDS,
  openQueue,
  readsInCommand,
  statusText,
  TOOL_DESCRIPTION,
  TOOL_NAME,
  type Input,
} from "@agents/docfix/docfix.ts";
import { line, span } from "@agents/kit-core/lines.ts";
import { draw } from "@agents/kit-core/paint/pi.ts";
import { DocsPanel, sidebarOptions, type PanelResult } from "./pi/panel.ts";
import { nodeHost } from "@agents/host/node.ts";
import { CHANGED, loadAll, newVersions, placeStore, saveSuggestion } from "@agents/docfix/store.ts";
import { loadQueue, reminderFor, runTool } from "./lib/tool.ts";

const STATUS_KEY = "docfix";

// `{ type: "string", enum }`, the shape pi-ai's StringEnum emits for providers without anyOf/const,
// built with TypeBox so `Type.Object` infers the union; StringEnum's pi-schema return (1.5.2) is
// `unknown` to TypeBox.
const stringEnum = <const T extends readonly string[]>(values: T) =>
  Type.Unsafe<T[number]>({ type: "string", enum: [...values] });

export default function (pi: ExtensionAPI) {
  const host = nodeHost();
  // What each suggestion file stood at when it was read: a write over a changed one is refused.
  const versions = newVersions();

  async function refresh(ctx: ExtensionContext) {
    if (!ctx.hasUI) return;
    const { open } = await loadQueue(host, versions, ctx.cwd);
    ctx.ui.setStatus(STATUS_KEY, statusText(open.length));
  }

  // The docs this session was reminded of: each gets one reminder.
  const reminded = new Set<string>();

  pi.on("session_start", (_event, ctx) => {
    reminded.clear();
    return refresh(ctx);
  });
  pi.on("agent_end", (_event, ctx) => refresh(ctx));

  // The first time a session reads a doc, the tool is named beside it: an agent that later
  // finds the doc wrong has it in mind. Only the result's text grows; the call is untouched.
  pi.on("tool_result", async (event, ctx) => {
    if (event.isError) return;
    const paths =
      event.toolName === "read"
        ? [String(event.input.path ?? "")]
        : event.toolName === "bash"
          ? readsInCommand(String(event.input.command ?? ""))
          : [];
    const text = await reminderFor(host, reminded, {
      cwd: ctx.cwd,
      session: ctx.sessionManager.getSessionId(),
      paths,
    });
    if (!text) return;
    return { content: [...event.content, { type: "text", text }] };
  });

  pi.registerTool({
    name: TOOL_NAME,
    label: "Doc fix",
    description: TOOL_DESCRIPTION,
    parameters: Type.Object({
      action: stringEnum(["suggest", "resolve"]),
      file: Type.Optional(Type.String({ description: "Repo-relative path of the doc (suggest)." })),
      kind: Type.Optional(stringEnum(KINDS)),
      claim: Type.Optional(
        Type.String({ description: "One line: what the doc should say, or why it is wrong." }),
      ),
      evidence: Type.Optional(
        Type.String({
          description:
            "The doc's line and what you saw that contradicts it: a code location, or a command and its output.",
        }),
      ),
      same_as: Type.Optional(
        Type.String({ description: 'Id of the listed suggestion this repeats, or "none".' }),
      ),
      id: Type.Optional(Type.String({ description: "The suggestion to resolve." })),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const fail = (text: string) => ({
        content: [{ type: "text" as const, text }],
        details: { ok: false },
        isError: true,
      });
      const answer = await runTool(host, versions, {
        cwd: ctx.cwd,
        now: new Date().toISOString(),
        session: `pi:${ctx.sessionManager.getSessionId()}`,
        input: params as Input,
      });
      if (!answer.ok) return fail(answer.text);
      await refresh(ctx);
      return {
        content: [{ type: "text" as const, text: answer.text }],
        details: { ok: true },
      };
    },
    renderResult(result, _options, theme) {
      const first = result.content[0];
      const text = first?.type === "text" ? (first.text.split("\n")[0] ?? "") : "";
      const ok = (result.details as { ok?: boolean } | undefined)?.ok !== false;
      // The result's first line, dim, or in the warning colour when the call failed.
      const row = line([span(text, { role: ok ? "dim" : "warning" })]);
      return { render: (width: number) => draw(theme, [row], width), invalidate() {} };
    },
  });

  pi.registerCommand("docfix", {
    description: "Review the doc suggestions agents filed for this repo",
    handler: async (_args, ctx) => {
      const where = await placeStore(host, ctx.cwd, false);
      if (typeof where === "string") return ctx.ui.notify(where, "warning");
      const load = () => loadAll(host, versions, where.dir);
      if (!ctx.hasUI || ctx.mode !== "tui") {
        const queue = openQueue(await load());
        ctx.ui.notify(
          queue.length === 0
            ? "No open doc suggestions."
            : queue.map((s) => `${s.target}: ${s.claim} (${s.id})`).join("\n"),
          "info",
        );
        return;
      }
      const initial = await load();
      let columns = () => process.stdout.columns || 80;
      const picked = await ctx.ui.custom<PanelResult>(
        (tui, theme, _keybindings, done) => {
          columns = () => tui.terminal.columns;
          return new DocsPanel(
            tui,
            theme,
            {
              dismiss: async (list) => {
                const now = new Date().toISOString();
                const refused = [];
                for (const s of list)
                  if (!(await saveSuggestion(host, versions, where.dir, dismiss(s, now))))
                    refused.push(s);
                await refresh(ctx);
                if (refused[0]) throw new Error(`${CHANGED(refused[0])}.`);
              },
            },
            initial,
            done,
          );
        },
        // A sidebar on the right, down to the editor, which stays in view.
        { overlay: true, overlayOptions: sidebarOptions(() => columns()) },
      );
      await refresh(ctx);
      if (!picked?.applied.length) return;
      // Drafted in the editor, after what the person already typed, not sent: they read it first.
      const draft = ctx.ui.getEditorText();
      const text = applyPrompt(picked.applied);
      ctx.ui.setEditorText(draft.trim() ? `${draft}\n\n${text}` : text);
      ctx.ui.notify("The apply prompt is in the editor: read it, then Enter to send", "info");
    },
  });
}
