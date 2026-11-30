/**
 * Prototype: an interactive line at the render site under the prompt (`PromptHint`).
 *
 * The engine's own line is kept as it draws it — the permission-mode pill, `? for shortcuts`,
 * `esc to interrupt`, and whatever else it puts there — and the status line's words are drawn
 * under it, at the right edge: the model, and the checkout with its branch. The whole of those
 * words is one control. A press on it opens a small menu in a pane, and the menu's rows run the
 * canonical commands (`/open`, `/git`) through the command API, so the real menus take over.
 *
 * What this probe measured (Claude Code 2.1.330, terminal): a `Button` does draw and does take a
 * click in this site, and the click's callback runs; the pane opens and the prompt's draft is kept.
 * The pane does not take the keyboard on its own, though: a key typed after the click reaches the
 * prompt and Escape reaches it too. A click on the pane's own body hands it the keyboard, and
 * Escape then closes it (`closeOnEscape`), or its rows and frame are clicked.
 *
 * `FOOTER_PROBE=off` makes the mod draw nothing, so the engine's own hint line can be photographed
 * from the same fixture.
 */
import type { EngineInterface, Register } from "claude-code";
import type { Line } from "@agents/kit-core/lines.ts";
import { cellWidth, span } from "@agents/kit-core/lines.ts";
import { paintLines, ring, RING, ringMove, stack } from "@agents/kit-core/paint/claude.tsx";
import { labelSpans } from "./lib/label.ts";

/** The pane's id. */
const PANE = "footer-probe";
/** The menu's rows: the two canonical commands, and the way out. */
const ROW_OPEN = "probe-folder";
const ROW_GIT = "probe-git";
const ROW_CLOSE = "probe-close";
const ROWS = [ROW_OPEN, ROW_GIT, ROW_CLOSE];
/** Keys each row answers, while the pane holds the keyboard. */
const KEYS: Record<string, string> = { [ROW_OPEN]: "o", [ROW_GIT]: "g", [ROW_CLOSE]: "c" };

let enabled = true;
let model = "";
let cwd = "";
let gitOutput: string | undefined;
/** The row the keyboard is on in the menu. */
let focus = 0;

/** Reads what the label says, once a session (and again after a turn): nothing here is per-render. */
async function loadLabel($: EngineInterface): Promise<void> {
  model = await $.session.model().catch(() => "");
  cwd = await $.session.cwd().catch(() => "");
  try {
    const ran = await $.process.run(["git", "status", "--porcelain=v2", "--branch"], { cwd });
    gitOutput = ran.exitCode === 0 ? ran.stdout : undefined;
  } catch {
    gitOutput = undefined;
  }
}

/** Opens the menu from the hint row: one press carries the address of the label. */
async function openMenu($: EngineInterface): Promise<void> {
  focus = 0;
  await $.ui.open({ id: PANE, title: "Footer probe", focus: true, closeOnEscape: true });
  await $.ui.invalidate("ui.render");
}

/** Closes the menu. The engine skips this mod's `ui.close` hook when the mod closes it. */
async function closeMenu($: EngineInterface): Promise<void> {
  focus = 0;
  await $.ui.close({ id: PANE });
  await $.ui.invalidate("ui.render");
}

/** What a row does: the canonical command, through the command API, in the same session. */
async function runRow($: EngineInterface, hit: string): Promise<void> {
  await closeMenu($);
  const command = hit === ROW_OPEN ? "open" : hit === ROW_GIT ? "git" : undefined;
  if (!command) return;
  try {
    await $.command.run({ command });
  } catch (error) {
    $.ui.log(`footer-probe: /${command} refused: ${String(error)}`);
  }
}

/** The menu's rows as the kit paints them: one control each, the way out last. */
function menuRows(): Line[] {
  const row = (hit: string, label: string): Line => ({
    spans: [span(label, { role: "text", hit }), span(` [${KEYS[hit]}]`, { role: "dim", hit })],
    hit,
  });
  return [
    { spans: [span("Footer probe", { role: "dim" })] },
    row(ROW_OPEN, "Folder menu"),
    row(ROW_GIT, "Git menu"),
    row(ROW_CLOSE, "Close"),
    { spans: [span("click a row · ctrl+x x closes", { role: "dim" })] },
  ];
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    enabled = (await $.env.get("FOOTER_PROBE")) !== "off";
    await loadLabel($);
    return next(e);
  });

  // The label's words change with the session's own state, not with a redraw: read them again as a
  // turn ends, so the branch a turn changed (a commit, a checkout) shows.
  on("turn.complete", async ($, e, next) => {
    await loadLabel($);
    await $.ui.invalidate("ui.render");
    return next(e);
  });

  on("ui.render", { component: "PromptHint" }, async ($, e, next) => {
    if (!enabled) return next(e);
    const els = $.ui.resolve(e);
    // The engine indents the line two cells and keeps as many at the right edge.
    const columns = Math.max(20, (e.viewport?.columns ?? 120) - 4);
    const label = labelSpans({ model, cwd, gitOutput, columns });
    const width = label.reduce((n, s) => n + cellWidth(s.text), 0);
    // The engine's own drawing stays as it is (`next(e)`): its pills are live, and the interrupt
    // and permission words are its own. The label takes a row under it, at the right edge.
    const theirs = await next(e);
    return stack(
      els,
      theirs,
      paintLines(els, [{ spans: label }], {
        press: () => openMenu($),
        width,
        indent: Math.max(0, columns - width),
      }),
    );
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e, next) => {
    if (e.requestId !== PANE) return next(e);
    const els = $.ui.resolve(e);
    const width = (e.props as { bodyColumns: number }).bodyColumns;
    const press = async (hit: string) => {
      if (hit === ROW_CLOSE) return closeMenu($);
      focus = Math.max(0, ROWS.indexOf(hit));
      await runRow($, hit);
    };
    const keys = ROWS.map((hit) => ({ key: KEYS[hit]!, press: () => press(hit) }));
    return stack(
      els,
      ring(els, () => press(ROWS[focus]!), keys),
      paintLines(els, menuRows(), { press, width }),
    );
  });

  on("ui.focus", { requestId: PANE }, async ($, e, next) => {
    const move = ringMove(e.element, (hit) => ROWS.includes(hit));
    if (move && "hit" in move) focus = Math.max(0, ROWS.indexOf(move.hit));
    else if (move?.by) focus = (focus + move.by + ROWS.length) % ROWS.length;
    return next(move ? { ...e, element: RING.park } : e);
  }).catch((_$, e, next) => next(e));

  // A pane the person closes (its frame's ✕ or ctrl+x x) and the mod hears about.
  on("ui.close", { id: PANE }, async ($, e, next) => {
    focus = 0;
    return next(e);
  });
};
