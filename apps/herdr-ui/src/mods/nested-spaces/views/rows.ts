// Sidebar row renderers: agent rows, subagent rows, bg helper rows, shell rows, and Answer/Peek controls.
import { plainText } from "@agents/herdr/ask.ts";
import type { Child } from "@agents/herdr/children.ts";
import { div, svg, type Context, type Element, type MouseButtonEvent } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { focused, openOverlay, run, settings } from "herdr";
import { answerAction, askOf } from "../../../shared/answer.ts";
import type { Theme } from "../../../shared/ui.ts";
import { agentName } from "../agent-name.ts";
import { childCounts, childRow, clean } from "../child-row.ts";
import { failedBg, ICON, mark, pic, soft, statusOf } from "../chips.ts";
import { agentLine, mix, shellName, span, waitingSince } from "../sidebar-logic.ts";
import type { AgentNode, ShellRow, SidebarAgent, SidebarTerminal, StatusSince } from "../types.ts";

/** Whether the focused pane is this agent's. Herdr keeps naming the last agent while a shell has focus. */
export function shows(address: string): boolean {
  const f = focused();
  return f?.terminal ? f.terminal === address : f?.agent === address;
}

export interface RowCallbacks {
  since: Record<string, StatusSince>;
  droppedAt: () => number;
  openAnswer: (t: SidebarAgent, kind: "popup" | "dialog") => void;
  toggleChip: (key: string, cx: Context) => void;
}

/** A blocked row's Answer control, or Peek for an agent with no question to answer here. */
export function answerControl(
  a: SidebarAgent,
  t: Theme,
  openAnswer: (t: SidebarAgent, kind: "popup" | "dialog") => void,
): Element | null {
  const action = answerAction(a);
  if (action === "none") return null;
  const peek = action === "peek";
  return h_flex()
    .id(`answer-${a.address}`)
    .flex_none()
    .h(24)
    .px(9)
    .items_center()
    .rounded(6)
    .bg(mix(t.accent!, t.background!, 0.45))
    .text_size(12)
    .font_medium()
    .text_color(t.foreground!)
    .hover((el) => el.bg(mix(t.accent!, t.background!, 0.6)))
    .tooltip(peek ? "Peek at it" : action === "popup" ? "Answer here" : "Answer in the agent")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      if (action === "popup") openAnswer(a, "popup");
      else run(peek ? "terminal.peek" : "agent.focus", { terminal: a.address });
    })
    .child(peek ? "Peek" : "Answer");
}

/** Two lines: the name, then its state and since when, or what it says. Sub-agents and settled rows keep to one. */
export function renderAgentRow(
  n: AgentNode,
  t: Theme,
  now: number,
  cb: RowCallbacks,
  {
    grab = null,
    end = false,
  }: { grab?: ((e: MouseButtonEvent, cx: Context) => void) | null; end?: boolean } = {},
): Element {
  const { a, depth, helpers } = n;
  const kids = n.children ?? [];
  const on = shows(a.address);
  const status = statusOf(a.status);
  const tone = status;
  const sub = depth > 1;
  const runner = a.program?.name || a.app || "Agent";
  const name = agentName(a) || runner;
  const label = { blocked: "Needs you", done: "Finished", working: "Working", idle: "Idle" }[
    status
  ];
  const since = waitingSince(a, cb.since[a.address]);
  const counts = childCounts(kids, n.more);
  const failed = helpers.filter(failedBg).length + counts.failed;
  const running = helpers.some((k) => k.status === "working") || counts.working > 0;
  const bgs = helpers.length;
  const chipKey = `chip-${a.address}`;
  const answer = n.settled ? null : answerControl(a, t, cb.openAnswer);
  const small = sub || Boolean(n.settled);
  const ask = answer && answerAction(a) === "popup" ? askOf(a) : null;
  const line = agentLine({
    status,
    label,
    msg: plainText(ask?.questions[0]?.question ?? a.report?.msg ?? undefined, 160),
    since,
    now,
  });
  return h_flex()
    .id(`agent-${a.address}`)
    .h(small ? 26 : 40)
    .flex_none()
    .pl(10 + (depth - 1) * 16)
    .pr(9)
    .gap(8)
    .items_center()
    .when(end, (el) => el.rounded_b(8))
    .when(on, (el) => el.bg(t.selected!))
    .hover((el) => el.bg(on ? t.selected! : t.hover!))
    .cursor_pointer()
    .tooltip(`${[...new Set([runner, name])].join(" · ")} · ${label}`)
    .when(Boolean(grab), (el) => el.on_mouse_down("left", grab!))
    .on_click(() => {
      // A drop ends over the row it moved to, which Herdr can count as a click on it.
      if (Date.now() - cb.droppedAt() < 300) return;
      run("agent.focus", { terminal: a.address });
    })
    .when(Boolean(a.pane), (el) =>
      el.on_mouse_down("right", () =>
        openOverlay({
          mod: "menu",
          kind: "popup",
          width: 220,
          height: 260,
          props: { tab: "pane", target: { pane: a.pane, terminal: a.address } },
        }),
      ),
    )
    .child(
      h_flex()
        .w(16)
        .h(small ? 26 : 25)
        .flex_none()
        .when(!small, (el) => el.self_start())
        .justify_center()
        .items_center()
        .tooltip(runner)
        .child(pic(t, a, small ? 12 : 15)),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(
          div()
            .truncate()
            .text_size(small ? 12 : 13)
            .line_height("18px")
            .when(!small, (el) => el.font_medium())
            .text_color(small ? t.muted! : t.foreground!)
            .child(name),
        )
        .when(!small, (el) =>
          el.child(
            div()
              .truncate()
              .text_size(11.5)
              .line_height("15px")
              .text_color(status === "idle" ? t.muted! : soft(t[tone] ?? t.dim!, t))
              .child(line),
          ),
        ),
    )
    .when(Boolean(answer), (el) => el.child(answer!))
    .when(helpers.length + kids.length > 0, (el) =>
      el.child(
        h_flex()
          .id(chipKey)
          .flex_none()
          .h(16)
          .px(6)
          .gap(4)
          .items_center()
          .rounded(8)
          .bg(failed ? `${t.ansi9!}1F` : t.selected!)
          .text_size(10)
          .text_color(failed ? t.ansi9! : t.dim!)
          .tooltip(
            [
              ...kids.map((c) => `${c.name} · ${childRow(c).label}`),
              ...(n.more ? [`and ${n.more} more`] : []),
              ...helpers.map((k) => clean(k.title) || k.address),
            ].join("\n"),
          )
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            cx.stop_propagation();
            cb.toggleChip(chipKey, cx);
          })
          .when(running, (el) => el.child(svg(ICON("spinner")).size(9).spin(900)))
          .child(
            [
              counts.total && `${counts.total} ${counts.total === 1 ? "agent" : "agents"}`,
              bgs && `${bgs} bg`,
              failed && `${failed} failed`,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
      ),
    )
    .child(
      h_flex()
        .flex_none()
        .w(14)
        .justify_center()
        .when(sub && tone !== "blocked", (m) => m.opacity(0.55))
        .tooltip(label ?? "")
        .child(mark(t, tone, sub ? 6 : 7)),
    );
}

/** A subagent row shown when its parent's chip is open. */
export function renderChildRow(
  c: Child,
  parent: SidebarAgent,
  depth: number,
  t: Theme,
  now: number,
  end = false,
): Element {
  const row = childRow(c);
  const working = c.state === "working";
  return h_flex()
    .id(`child-${parent.address}-${c.id}`)
    .h(row.line ? 38 : 26)
    .flex_none()
    .pl(10 + (depth - 1) * 16)
    .pr(9)
    .gap(8)
    .items_center()
    .when(end, (el) => el.rounded_b(8))
    .hover((el) => el.bg(t.hover!))
    .cursor_pointer()
    .tooltip(row.tooltip)
    .on_click(() => run("agent.focus", { terminal: parent.address }))
    .child(svg(ICON("layers")).size(11).flex_none().text_color(t.dim!))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(
          div().truncate().text_size(12).line_height("16px").text_color(t.muted!).child(c.name),
        )
        .when(Boolean(row.line), (el) =>
          el.child(
            div().truncate().text_size(11).line_height("14px").text_color(t.dim!).child(row.line),
          ),
        ),
    )
    .when(working && c.since !== null, (el) =>
      el.child(
        div()
          .flex_none()
          .text_size(10)
          .text_color(t.dim!)
          .child(span(Math.max(0, now - (c.since ?? now)))),
      ),
    )
    .child(
      h_flex()
        .flex_none()
        .w(14)
        .justify_center()
        .tooltip(row.label)
        .when(row.tone !== "blocked", (m) => m.opacity(0.55))
        .child(mark(t, row.tone, 5)),
    );
}

/** A bg helper row shown when its parent's chip is open. */
export function renderHelperRow(k: SidebarTerminal, depth: number, t: Theme, end = false): Element {
  const status = statusOf(k.status);
  const monoFont = (settings() as { font_family?: string } | null)?.font_family ?? "JetBrains Mono";
  return h_flex()
    .id(`helper-${k.address}`)
    .h(24)
    .flex_none()
    .pl(10 + (depth - 1) * 16)
    .pr(9)
    .gap(8)
    .items_center()
    .when(end, (el) => el.rounded_b(8))
    .hover((el) => el.bg(t.hover!))
    .cursor_pointer()
    .tooltip(clean(k.title) || k.address)
    .on_click(() => run("terminal.peek", { terminal: k.address }))
    .child(svg(ICON("terminal")).size(11).flex_none().text_color(t.dim!))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(11)
        .font_family(monoFont)
        .text_color(t.dim!)
        .child(clean(k.title) || k.address),
    )
    .child(
      h_flex()
        .flex_none()
        .w(14)
        .justify_center()
        .when(status !== "blocked", (m) => m.opacity(0.55))
        .child(mark(t, status, 5)),
    );
}

/** A shell row in a checkout card. */
export function renderShellRow(p: ShellRow, t: Theme, now: number, end: boolean): Element {
  const busy = Boolean(p.program) && !p.program?.shell;
  const open = p.opened === null ? "" : span(now - p.opened);
  const line = [busy ? "Running" : "Shell", open && `open ${open}`].filter(Boolean).join(" · ");
  const on = focused()?.terminal === p.terminal;
  return h_flex()
    .id(`shell-${p.terminal}`)
    .h(40)
    .flex_none()
    .pl(10)
    .pr(6)
    .gap(8)
    .items_center()
    .when(end, (el) => el.rounded_b(8))
    .when(on, (el) => el.bg(t.selected!))
    .hover((el) => el.bg(on ? t.selected! : t.hover!))
    .cursor_pointer()
    .tooltip(p.cwd ?? "")
    .on_click(() => run("pane.focus", { terminal: p.terminal }))
    .on_mouse_down("right", () =>
      openOverlay({
        mod: "menu",
        kind: "popup",
        width: 220,
        height: 260,
        props: { tab: "pane", target: { pane: p.pane, terminal: p.terminal } },
      }),
    )
    .child(
      h_flex()
        .w(16)
        .h(25)
        .flex_none()
        .self_start()
        .justify_center()
        .items_center()
        .child(svg(ICON("terminal")).size(14).text_color(t.foreground!)),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(
          div()
            .truncate()
            .text_size(13)
            .line_height("18px")
            .font_medium()
            .text_color(t.foreground!)
            .child(p.tabName || shellName(clean(p.title)) || p.program?.name || "Shell"),
        )
        .child(
          div().truncate().text_size(11.5).line_height("15px").text_color(t.muted!).child(line),
        ),
    )
    .child(
      div()
        .id(`shell-close-${p.terminal}`)
        .size(18)
        .flex()
        .items_center()
        .justify_center()
        .rounded(4)
        .text_color(t.dim!)
        .hover((b) => b.bg(t.selected!).text_color(t.foreground!))
        .tooltip("Close")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("pane.close", { pane: p.pane });
        })
        .child(svg(ICON("x")).size(10)),
    );
}
