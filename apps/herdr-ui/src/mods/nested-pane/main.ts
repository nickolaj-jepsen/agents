import { View, div, svg, image, type Color, type Element } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, home, type Program } from "herdr";
import { showJump } from "./jump.ts";
import { tilde } from "../../shared/platform.ts";
import { chromeIcon, colors, modIcon, type Theme } from "../../shared/ui.ts";

function icon(p: Program | null | undefined, size: number, color: Color): Element | null {
  if (!p?.icon) return null;
  return p.tint
    ? svg(p.icon).size(size).flex_none().text_color(color)
    : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd: string | null | undefined): string {
  return cwd ? tilde(cwd, home()) : "";
}

function programInk(t: Theme, background: string): Theme {
  const rgb = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const linear = (channel: number): number => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]!) + 0.7152 * linear(rgb[1]!) + 0.0722 * linear(rgb[2]!);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = (weight: number): Color =>
    ("#" +
      rgb
        .map((channel) =>
          Math.round(channel + (ink - channel) * weight)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")) as Color;
  const foreground = mix(1);
  return {
    ...t,
    foreground,
    muted: foreground,
    dim: mix(0.78),
    hover: mix(0.12),
    accent: foreground,
    working: foreground,
    blocked: foreground,
    done: foreground,
  };
}

export default class Pane extends View {
  hovered = false;

  override init(): void {
    this.hovered = false;
  }

  button(
    t: Theme,
    id: string,
    iconName: string,
    command: string,
    args: Record<string, unknown>,
  ): Element {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim!)
      .hover((s) => s.bg(t.hover!).text_color(t.foreground!))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(modIcon("pane", iconName)).size(14));
  }

  override render(): Element {
    const pane = (props() as { pane?: string } | undefined)?.pane;
    const all = panes();
    const p = all.find((item) => item.pane === pane);
    if (!p) return div();
    const base = colors();
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name =
      p.name ||
      ((p.program?.agent || p.program?.shell) && p.program.name) ||
      title ||
      p.program?.name ||
      "terminal";
    const pic = icon(p.program, 14, p.focused ? t.foreground! : t.dim!);
    const st = p.status;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, (el) => el.bg(t.background!))
      .text_size(12.5)
      .on_hover((hovered, cx) => {
        this.hovered = hovered;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) =>
        el.child(
          div()
            .flex_none()
            .opacity(p.focused || background ? 1 : 0.6)
            .child(pic!),
        ),
      )
      .child(
        div()
          .flex_none()
          .truncate()
          .max_w(260)
          .font_medium()
          .text_color(p.focused ? t.foreground! : t.muted!)
          .child(name),
      )
      .when(p.zoomed, (el) =>
        el.child(
          h_flex()
            .id(`ph-zoomed-${pane}`)
            .flex_none()
            .h(20)
            .px(7)
            .gap(5)
            .items_center()
            .rounded(6)
            .bg(`${t.accent!}24`)
            .text_size(11)
            .font_medium()
            .text_color(t.accent!)
            .cursor_pointer()
            .hover((s) => s.bg(`${t.accent!}38`))
            .tooltip("Show all panes")
            .on_click((_e, cx) => {
              cx.stop_propagation();
              run("pane.zoom", { pane });
            })
            .child(svg(modIcon("pane", "unzoom")).size(12))
            .child(`Zoomed · ${all.filter((o) => o.tab === p.tab).length} panes`),
        ),
      )
      .child(
        div()
          .flex_1()
          .truncate()
          .text_color(t.dim!)
          .child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd)),
      )
      .when(st === "working", (el) =>
        el.child(svg(chromeIcon("spinner")).size(12).flex_none().text_color(t.working!).spin(900)),
      )
      .when(st === "blocked", (el) =>
        el.child(
          div()
            .flex_none()
            .px(6)
            .h(18)
            .flex()
            .items_center()
            .rounded(5)
            .bg(`${t.blocked!}26`)
            .text_size(10.5)
            .font_semibold()
            .text_color(t.blocked!)
            .child("Needs you"),
        ),
      )
      .when(st === "done", (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.done!)))
      .when(this.hovered, (el) =>
        el
          .child(
            this.button(t, `ph-r-${pane}`, "split-right", "pane.split", {
              direction: "right",
              pane,
            }),
          )
          .child(
            this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }),
          )
          .child(
            this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }),
          )
          .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })),
      )
      .when(showJump(p), (el) =>
        el.child(
          h_flex()
            .id(`ph-end-${pane}`)
            .flex_none()
            .h(20)
            .px(7)
            .gap(4)
            .items_center()
            .rounded(6)
            .bg(t.hover!)
            .text_size(11)
            .font_medium()
            .text_color(t.foreground!)
            .cursor_pointer()
            .hover((s) => s.bg(`${t.dim!}44`))
            .tooltip("Jump to the end")
            .on_click((_e, cx) => {
              cx.stop_propagation();
              run("terminal.scroll", { terminal: p.terminal, to: "bottom" });
            })
            .child("↓ End"),
        ),
      );
  }
}
