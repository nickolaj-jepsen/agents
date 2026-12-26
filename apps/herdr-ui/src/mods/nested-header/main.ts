import { View, div, svg, image, type Element, type MouseButtonEvent } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import {
  spaces,
  agents,
  panes,
  run,
  openOverlay,
  window,
  keys,
  layout,
  settings,
  setWindowTitle,
  setBadge,
} from "herdr";
import { label } from "./tab-label.ts";
import { badge, formatShortcut, needCount } from "./status.ts";
import { newSwipe, wheelStep, readPanels, type SwipeState } from "./wheel.ts";
import { dropIndex, moved, SLOP } from "../../shared/drop.ts";
import { findNode as find, type LayoutNode } from "../../shared/layout.ts";
import { readShared, writeShared } from "../../shared/bus.ts";
import { chromeIcon, colors, modIcon } from "../../shared/ui.ts";

type Space = ReturnType<typeof spaces>[number];
type Tab = Space["tabs"][number];

interface TabDrag {
  id: string;
  from: number;
  x: number;
  start: number;
  sizes: number[];
  over: number | null;
}

interface PendingPanel {
  want: string | null;
  until: number;
}

type MouseEventWithLocal = MouseButtonEvent & { local_position?: { x: number; y: number } };

export default class Tabs extends View {
  drag: TabDrag | null = null;
  sizes: Record<string, number> = {};
  scroll!: ScrollHandle;
  panels: Record<string, string | null> = {};
  swipe: SwipeState = newSwipe();
  space: string | null | undefined = undefined;
  pending: PendingPanel | null = null;
  queue = false;
  title: string | undefined = undefined;
  dock: string | null | undefined = undefined;
  selected: string | undefined = undefined;
  selectedIndex = -1;

  override init(): void {
    // A press on a tab: { id, from, x, start, sizes, over } while the button is down, `over` set
    // once the pointer has moved far enough for it to be a drag.
    this.drag = null;
    this.sizes = {};
    this.scroll = ScrollHandle.new();
    this.panels = readPanels(localStorage.getItem("panels"));
    this.swipe = newSwipe();
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(
    space: Space | undefined,
    panel: LayoutNode | null,
    body: LayoutNode | null,
    enabled: string[],
  ): void {
    if (!space || !panel) return;
    const now = panel.hidden ? null : (body?.active ?? null);
    // The queue isn't about one space: it stays open across switches and isn't
    // remembered; closing it brings back this space's own choice.
    if (now === "workqueue") {
      this.space = space.id;
      this.pending = null;
      this.queue = true;
      return;
    }
    if (this.queue) {
      this.queue = false;
      if (now === null) this.space = null;
    }
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id;
      this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null;
        const want = stored !== null && enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) {
            run("layout.select", { stack: "panel-body", child: want });
            run("layout.show", { id: "panel" });
          } else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // The palette key as actually bound, not a hardcoded one; without a binding the button still
  // says what it opens.
  paletteKey(): string {
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    return formatShortcut(b?.keys, window()?.platform === "macos") || "Commands";
  }

  // `<space> · <branch> — N need you`, for window switchers and time trackers, and the Dock badge
  // (macOS alone shows it). Each is set only when it changes: the last call of any mod wins, and it
  // does not outlive the app.
  announce(space: Space | undefined): void {
    const needs = agents().filter((a) => a.status === "blocked").length;
    const where = (space ? [space.name, space.branch].filter(Boolean).join(" · ") : "") || "Herdr";
    const title = needs > 0 ? `${where} — ${needCount(needs)}` : where;
    if (title !== this.title) {
      this.title = title;
      setWindowTitle(title);
    }
    const dock = badge(needs, window()?.platform);
    if (dock !== this.dock) {
      this.dock = dock;
      setBadge(dock);
    }
  }

  override render(): Element {
    const t = colors();
    const space = spaces().find((p) => p.active);
    this.announce(space);
    const tabs = space?.tabs ?? [];
    // While a tab is held, the others are drawn as if it had already landed.
    const drag = this.drag;
    const dragging = drag !== null && drag.over !== null && tabs[drag.from]?.id === drag.id;
    const shown = dragging ? moved(tabs, drag.from, drag.over!) : tabs;
    const active = shown.findIndex((tab) => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e: unknown, cx: { stop_propagation(): void }): void => cx.stop_propagation();
    const button = (id: string, iconEl: Element, action: () => void): Element =>
      div()
        .id(id)
        .size(28)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(6)
        .text_color(t.dim!)
        .hover((s) => s.bg(t.hover!).text_color(t.foreground!))
        .on_mouse_down("left", stop)
        .on_click(action)
        .child(iconEl);
    const item = (c: Tab, i: number): Element => {
      const lead =
        panes().find((p) => p.tab === c.id && p.program?.agent) ??
        panes().find((p) => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      const held = dragging && drag.id === c.id;
      const statusColor =
        c.status === "blocked" ? t.blocked! : c.status === "done" ? t.done! : t.muted!;
      return (
        h_flex()
          .id(`tab-${c.id}`)
          .h(28)
          .px(10)
          .gap(7)
          .rounded(7)
          .items_center()
          .flex_none()
          .text_size(12.8)
          // A rename or status dot on this or an earlier tab can push the active one out.
          .on_size_change((size, cx) => {
            this.sizes[c.id] = size.width;
            if (i <= active && !this.drag) {
              this.scroll.scroll_to_item(active);
              cx.notify();
            }
          })
          .border(1)
          .border_color(c.active ? t.border! : t.chrome!)
          .bg(c.active || held ? t.raised! : t.chrome!)
          .opacity(held ? 0.7 : 1)
          .text_color(c.active ? t.foreground! : t.muted!)
          .hover((s) => s.bg(t.hover!))
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            const ev = e as MouseEventWithLocal;
            const from = tabs.findIndex((x) => x.id === c.id);
            this.drag = {
              id: c.id,
              from,
              x: ev.position.x,
              // The tab's own left edge in the window; the others follow from their widths.
              start: ev.position.x - (ev.local_position?.x ?? 0),
              sizes: tabs.map((x) => this.sizes[x.id] ?? 0),
              over: null,
            };
            if (ev.click_count === 2) run("tab.rename", { id: c.id });
          })
          .on_mouse_up("left", () => {
            // A drag drops in the window's handler; only a press and release on one tab selects.
            const press = this.drag;
            if (press && press.id === c.id && press.over === null) {
              this.drag = null;
              run("tab.select", { id: c.id });
            }
          })
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            openOverlay({
              mod: "menu",
              kind: "popup",
              width: 200,
              props: { tab: "tab", target: { id: c.id, space: space?.id } },
            });
          })
          .when(Boolean(program?.icon), (el) =>
            el.child(
              program!.tint
                ? svg(program!.icon!).size(14).text_color(t.muted!)
                : image(program!.icon!).size(14),
            ),
          )
          .child(
            div()
              .max_w(170)
              .truncate()
              .child(c.zoomed ? `${name} Z` : name),
          )
          .when(c.status === "working", (el) =>
            el.child(
              svg(chromeIcon("spinner")).size(12).flex_none().text_color(t.working!).spin(900),
            ),
          )
          .when(c.status === "blocked" || c.status === "done", (el) =>
            el.child(div().size(6).rounded(3).bg(statusColor)),
          )
          .when(c.active, (el) =>
            el.child(
              div()
                .id(`close-${c.id}`)
                .text_color(t.dim!)
                .on_mouse_down("left", stop)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  run("tab.close", { id: c.id });
                })
                .child(svg(modIcon("pane", "close")).size(12)),
            ),
          )
      );
    };
    const root = layout();
    const sidebar = find(root, "sidebar");
    const w = window();
    const panel = find(root, "panel");
    const body = find(root, "panel-body");
    // The panels a look lists are the Files and Changes ones; the queue and the notes are beside
    // them whatever it says, so a space that had the notes open gets them back.
    const enabled = [...(readShared("workspace.panels") ?? ["files", "changes"]), "notes"];
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (
      id: string,
      text: string,
      iconPath: string,
      count = 0,
      tip = "",
    ): Element => {
      const on = Boolean(panel && !panel.hidden && body?.active === id);
      return h_flex()
        .id(`panel-${id}`)
        .h(28)
        .px(9)
        .gap(6)
        .flex_none()
        .items_center()
        .rounded(6)
        .text_size(12)
        .bg(on ? t.selected! : t.chrome!)
        .text_color(on ? t.foreground! : t.muted!)
        .hover((s) => s.bg(t.hover!))
        .on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else {
            run("layout.select", { stack: "panel-body", child: id });
            run("layout.show", { id: "panel" });
          }
        })
        .when(tip !== "", (el) => el.tooltip(tip))
        .child(svg(iconPath).size(14))
        .child(text)
        .when(count > 0, (el) =>
          el.child(
            div()
              .px(5)
              .rounded(8)
              .bg(on ? t.hover! : t.selected!)
              .text_size(10.5)
              .text_color(t.foreground!)
              .child(String(count)),
          ),
        );
    };
    const queue = readShared("workqueue");
    const waiting = (queue?.work ?? 0) + (queue?.personal ?? 0);
    // Notes written since this session first saw the shown repository; the tab clears it.
    const notes = readShared("notes");
    const unread = notes?.badge ?? 0;
    const noteTip =
      unread === 0
        ? ""
        : `${unread} new note${unread === 1 ? "" : "s"} since you last opened Notes${
            notes?.newest ? `, last ${notes.newest}` : ""
          }`;
    const sidebarWidth = sidebar?.hidden ? 0 : (sidebar?.size?.px ?? 268);
    const compact = sidebarWidth < 160;
    const toggle = (): void => {
      if (!compact) writeShared("sidebar.width", sidebarWidth);
      run("layout.resize", {
        id: "sidebar",
        px: compact ? (readShared("sidebar.width") ?? 268) : w?.platform === "macos" ? 76 : 44,
      });
    };
    // macOS draws its window buttons over this bar at the layout's traffic_lights
    // (window points, unzoomed; about 52 wide). Clear them by 12, measured from this
    // bar's own left edge, which the root's padding puts 8 in.
    const trafficLights = (root as (LayoutNode & { traffic_lights?: [number, number] }) | null)
      ?.traffic_lights;
    const lights =
      w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && trafficLights
        ? Math.max(16, (trafficLights[0] + 52) / (Number(settings().zoom) || 1) + 4)
        : 16;
    // `buttons`: where the system draws none (Windows, and Linux without decorations).
    return h_flex()
      .size_full()
      .min_w(0)
      .px(16)
      .pl(lights)
      .gap(3)
      .items_center()
      .rounded(10)
      .overflow_hidden()
      .bg(t.chrome!)
      .border(1)
      .border_color(t.border!)
      .on_window_mouse_move((e, cx) => {
        const d = this.drag;
        if (!d) return;
        // A release outside the window never arrives: the next move says no button is down.
        if (e.pressed_button !== "left") {
          this.drag = null;
          if (d.over !== null) cx.notify();
          return;
        }
        if (d.over === null && Math.abs(e.position.x - d.x) < SLOP) return;
        const over = dropIndex({
          sizes: d.sizes,
          gap: 3,
          from: d.from,
          fromStart: d.start,
          pointer: e.position.x,
        });
        if (over !== d.over) {
          d.over = over;
          cx.notify();
        }
      })
      .on_window_mouse_up("left", (_e, cx) => {
        const d = this.drag;
        // A press that never became a drag is a click: the tab's own handler finishes it.
        if (!d || d.over === null) return;
        this.drag = null;
        if (d.over !== d.from) run("tab.move", { id: d.id, index: d.over + 1 });
        cx.notify();
      })
      .on_scroll_wheel((e) => {
        const step = wheelStep(this.swipe, e, Date.now());
        if (step) run(step);
      })
      .child(
        h_flex()
          .w(Math.max(compact ? 30 : 120, sidebarWidth - 11 - (lights - 16)))
          .flex_none()
          .pr(compact ? 0 : 12)
          .gap(8)
          .items_center()
          .when(!compact, (el) =>
            el
              .child(image("frame/welcome/herdr.png").size(20).rounded(5))
              .child(
                div()
                  .flex_1()
                  .text_size(13)
                  .font_semibold()
                  .text_color(t.foreground!)
                  .child("Herdr"),
              )
              .child(
                div()
                  .id("header-palette")
                  .h(28)
                  .px(6)
                  .flex_none()
                  .flex()
                  .items_center()
                  .rounded(6)
                  .text_size(11)
                  .text_color(t.dim!)
                  .hover((s) => s.bg(t.hover!).text_color(t.foreground!))
                  .tooltip("Commands")
                  .on_mouse_down("left", stop)
                  .on_click(() => run("app.palette"))
                  .child(this.paletteKey()),
              )
              .child(
                button("header-search", svg(chromeIcon("search")).size(14), () =>
                  run("mod.open", { name: "picker" }),
                ),
              ),
          )
          .child(button("header-sidebar", svg(chromeIcon("sidebar")).size(14), toggle)),
      )
      .child(
        h_flex()
          .id("tab-scroll")
          .flex_1()
          .min_w(0)
          .h_full()
          .items_center()
          .gap(3)
          .overflow_x_scrollbar()
          .track_scroll(this.scroll)
          .on_size_change((_size, cx) => {
            if (active >= 0) {
              this.scroll.scroll_to_item(active);
              cx.notify();
            }
          })
          .children(shown.map(item)),
      )
      .child(
        button("tab-new", svg(chromeIcon("plus")).size(14), () =>
          openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }),
        ),
      )
      .child(div().w(1).h(16).mx(6).flex_none().bg(t.border!))
      .when(enabled.includes("files"), (el) =>
        el.child(panelButton("files", "Files", modIcon("files", "file"))),
      )
      .when(enabled.includes("changes"), (el) =>
        el.child(panelButton("changes", "Changes", modIcon("changes", "changes"))),
      )
      .child(panelButton("workqueue", "Queue", modIcon("workqueue", "inbox"), waiting))
      .child(panelButton("notes", "Notes", modIcon("notes", "note"), unread, noteTip))
      .when(Boolean(w?.buttons), (el) =>
        el
          .child(
            button("window-minimize", svg(modIcon("tabs", "win-min")).size(16), () =>
              run("window.minimize"),
            ),
          )
          .child(
            button(
              "window-maximize",
              svg(modIcon("tabs", w?.maximized ? "win-restore" : "win-max")).size(16),
              () => run("window.maximize"),
            ),
          )
          .child(
            button("window-close", svg(modIcon("tabs", "win-close")).size(16), () =>
              run("window.close"),
            ),
          ),
      );
  }
}
