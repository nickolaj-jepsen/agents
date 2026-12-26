import { div, image, svg, type Color, type Context, type Element } from "gpui-kit";
import { h_flex } from "gpui-base";
import { FLEXOKI } from "../../shared/machine.ts";
import { chromeIcon, modIcon, type Theme } from "../../shared/ui.ts";
import type { LandingChipData } from "./landing.ts";
import {
  failedBg,
  finishedBg,
  isBg,
  isHelper,
  mix,
  ranked,
  STATES,
  statusOf,
  type AgentStatus,
  type BgCandidate,
} from "./sidebar-logic.ts";
import type { GitFacts, PrInfo } from "./types.ts";

export { failedBg, finishedBg, isBg, isHelper, ranked, STATES, statusOf };
export type { AgentStatus, BgCandidate };

export const ICON = chromeIcon;
export const OWN = (name: string): string => modIcon("nested-spaces", name);

export const HUES: readonly Color[] = [
  FLEXOKI.purple,
  FLEXOKI.yellow,
  FLEXOKI.magenta,
  FLEXOKI.blue,
];
export const PINE: Color = FLEXOKI.cyan;

export const fill = (color: Color, t: Theme): Color => mix(color, t.background!, 0.27);
export const soft = (color: Color, t: Theme): Color => mix(color, t.foreground!, 0.5);

export const gitTip = (g: GitFacts | null | undefined): string =>
  g?.dirty === true
    ? "Uncommitted changes (including untracked files)"
    : g?.dirty === false
      ? "Working tree clean"
      : "Git status unavailable";

// A checkout's diff against HEAD, as +added −removed.
export function lineBits(g: GitFacts | null | undefined, t: Theme): Element {
  const lines = g?.lines;
  return h_flex()
    .flex_none()
    .gap(4)
    .items_center()
    .text_size(10.5)
    .font_normal()
    .when((lines?.added ?? 0) > 0, (el) =>
      el.child(div().text_color(soft(t.ansi10!, t)).child(`+${lines!.added}`)),
    )
    .when((lines?.removed ?? 0) > 0, (el) =>
      el.child(div().text_color(soft(t.ansi9!, t)).child(`\u2212${lines!.removed}`)),
    );
}

// Its commits ahead of and behind upstream, beside the branch they belong to.
export function commitBits(g: GitFacts | null | undefined, t: Theme): Element {
  return h_flex()
    .flex_none()
    .gap(3)
    .items_center()
    .text_size(10.5)
    .font_semibold()
    .when((g?.ahead ?? 0) > 0, (el) =>
      el.child(
        div()
          .text_color(soft(t.ansi10!, t))
          .tooltip("Commits ahead of upstream")
          .child(`\u2191${g!.ahead}`),
      ),
    )
    .when((g?.behind ?? 0) > 0, (el) =>
      el.child(
        div()
          .text_color(soft(t.ansi9!, t))
          .tooltip("Commits behind upstream")
          .child(`\u2193${g!.behind}`),
      ),
    );
}

export function prChip(pr: PrInfo, t: Theme): Element {
  const state =
    pr.state === "MERGED" ? "merged" : pr.failing ? "failing" : pr.draft ? "draft" : "open";
  const color: Color = { merged: t.ansi5!, failing: t.ansi9!, draft: t.dim!, open: t.ansi2! }[
    state
  ];
  return div()
    .id(`pr-${pr.url}`)
    .flex_none()
    .px(5)
    .rounded(4)
    .bg(`${color}33`)
    .text_size(10.5)
    .font_semibold()
    .text_color(soft(color, t))
    .cursor_pointer()
    .tooltip(`#${pr.number} · ${state}\n${pr.title}`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      cx.open_url(pr.url);
    })
    .child(`#${pr.number}`);
}

// Whether the branch is in the default one (landing.ts): a merged PR's color once nothing is
// left to land, dim while some commits or uncommitted changes are.
export function landedChip(key: string, { text, tip, whole }: LandingChipData, t: Theme): Element {
  const color: Color = whole ? t.ansi5! : t.dim!;
  return div()
    .id(`landed-${key}`)
    .flex_none()
    .px(5)
    .rounded(4)
    .bg(`${color}33`)
    .text_size(10.5)
    .font_semibold()
    .text_color(soft(color, t))
    .tooltip(tip)
    .child(text);
}

export function mark(t: Theme, status: string, size: number): Element {
  const color: Color = t[status] ?? t.dim!;
  if (status === "working")
    return svg(ICON("spinner"))
      .size(size + 4)
      .spin(900)
      .text_color(color);
  return status === "idle"
    ? div()
        .size(size)
        .rounded(size / 2)
        .border(1)
        .border_color(color)
    : div()
        .size(size)
        .rounded(size / 2)
        .bg(color);
}

export function pic(t: Theme, a: BgCandidate, size: number): Element {
  if (isBg(a))
    return svg(ICON("terminal"))
      .size(size - 1)
      .text_color(t.dim!);
  const program = a.program;
  if (program?.icon)
    return (program.tint ? svg(program.icon).text_color(t.muted!) : image(program.icon)).size(size);
  return svg(ICON("terminal")).size(size).text_color(t.dim!);
}

// A button that is part of the bar or tab it sits in: no box of its own until pointed at.
export function iconButton(
  t: Theme,
  {
    id,
    icon,
    size = 12,
    tip,
    width = 24,
    height = 22,
  }: { id: string; icon: string; size?: number; tip: string; width?: number; height?: number },
  click: (cx: Context) => void,
): Element {
  return h_flex()
    .id(id)
    .w(width)
    .h(height)
    .flex_none()
    .justify_center()
    .items_center()
    .rounded(5)
    .text_color(t.muted!)
    .cursor_pointer()
    .hover((b) => b.bg(`${t.foreground!}26`).text_color(t.foreground!))
    .tooltip(tip)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      click(cx);
    })
    .child(svg(icon).size(size).flex_none());
}
