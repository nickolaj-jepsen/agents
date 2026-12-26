// Work queue panel, card, menu, and clone picker renderers.
import { div, svg, type Color, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, openOverlay, panes, props, run, type PaneInfo, type SpaceInfo } from "herdr";
import { readShared } from "../../shared/bus.ts";
import { baseOf as base } from "../../shared/platform.ts";
import { chromeIcon, modIcon, spinner, type Theme } from "../../shared/ui.ts";
import { refresh, spaceFor, store, workClones, type FeedKind } from "./feeds.ts";
import { ago, needs, type CardSignal, type WorkCard, type WorkTab } from "./queue.ts";

const ICON = chromeIcon;
const OWN = (name: string): string => modIcon("workqueue", name);
const CAP = 6;

export interface PanelCallbacks {
  tab: WorkTab;
  open: Set<string>;
  setTab: (tab: WorkTab, cx: Context) => void;
}

export function renderPanel(t: Theme, cb: PanelCallbacks): Element {
  readShared("workqueue"); // redraw with the feed
  const ps = panes();
  const tabs = store.tabs;
  const tab = tabs[cb.tab];

  const segment = (id: WorkTab, label: string) => {
    const on = cb.tab === id;
    const n = needs(tabs[id]);
    return h_flex()
      .id(`wq-tab-${id}`)
      .flex_1()
      .h(24)
      .gap(6)
      .items_center()
      .justify_center()
      .rounded(6)
      .text_size(12)
      .bg(on ? t.selected! : t.background!)
      .text_color(on ? t.foreground! : t.muted!)
      .cursor_pointer()
      .hover((s) => s.text_color(t.foreground!))
      .on_click((_e, cx) => cb.setTab(id, cx))
      .child(label)
      .when(n > 0, (el) =>
        el.child(
          div()
            .text_size(11)
            .text_color(on ? t.muted! : t.dim!)
            .child(String(n)),
        ),
      );
  };

  const body: Element[] = [];
  const section = (id: string, label: string, cards: readonly WorkCard[], kinds: FeedKind[]) => {
    if (!cards.length && !(id === "linear" && store.errors.linear)) return;
    body.push(renderSectionHead(id, label, cards.length, kinds, t));
    const all = cb.open.has(id);
    const shown = all ? cards : cards.slice(0, CAP);
    for (const c of shown) body.push(renderCard(c, t, ps, cb.tab));
    if (cards.length > CAP)
      body.push(
        renderFold(
          id,
          all ? "Show fewer" : `${cards.length - CAP} more`,
          cb.open.has(id),
          t,
          () => {
            if (all) cb.open.delete(id);
            else cb.open.add(id);
          },
        ),
      );
  };

  section("review", "Review", tab.review, ["gh"]);
  section("mine", "Mine", tab.mine, ["gh"]);
  if (tab.dormant.length) {
    const all = cb.open.has("dormant");
    if (!tab.mine.length) body.push(renderSectionHead("mine", "Mine", 0, ["gh"], t));
    body.push(
      renderFold("dormant", `${tab.dormant.length} dormant`, all, t, () => {
        if (all) cb.open.delete("dormant");
        else cb.open.add("dormant");
      }),
    );
    if (all) for (const c of tab.dormant) body.push(renderCard(c, t, ps, cb.tab, true));
  }
  if (cb.tab === "work") section("linear", "Linear", tab.linear, ["linear"]);
  const failed = !store.gh && store.errors.gh;
  if (failed) body.unshift(renderFailed(t));
  else if (!body.length)
    body.push(
      div()
        .pt(24)
        .w_full()
        .flex()
        .justify_center()
        .text_color(t.dim!)
        .child(store.gh ? "Nothing needs you." : "Loading…"),
    );
  if (store.errors.gh && store.gh)
    body.unshift(renderProblem("gh", `GitHub: ${store.errors.gh}`, t));
  const [ignored] = store.machine.problems;
  if (ignored) body.unshift(renderProblem("machine", `herdr-ui.json: ${ignored}`, t));

  return v_flex()
    .id("wq-root")
    .size_full()
    .min_h(0)
    .gap(10)
    .bg(t.canvas!)
    .text_size(12)
    .child(
      h_flex()
        .flex_none()
        .p(2)
        .gap(2)
        .rounded(8)
        .bg(t.background!)
        .child(segment("work", "Work"))
        .child(segment("personal", "Personal")),
    )
    .child(v_flex().id("wq-scroll").flex_1().min_h(0).gap(6).overflow_y_scrollbar().children(body));
}

function renderFailed(t: Theme): Element {
  return v_flex()
    .id("wq-failed")
    .pt(24)
    .px(12)
    .gap(6)
    .items_center()
    .child(div().text_color(t.blocked!).child("Couldn't load GitHub"))
    .child(
      div()
        .text_size(11)
        .text_color(t.dim!)
        .whitespace_normal()
        .text_center()
        .child(store.errors.gh ?? ""),
    )
    .child(
      div()
        .id("wq-retry")
        .px(10)
        .h(24)
        .flex()
        .items_center()
        .rounded(6)
        .text_size(11.5)
        .bg(t.background!)
        .text_color(t.foreground!)
        .cursor_pointer()
        .hover((s) => s.bg(t.selected!))
        .when(Boolean(store.busy.gh), (el) => el.text_color(t.dim!))
        .on_click((_e, cx) =>
          cx.spawn(async (cx) => {
            const work = refresh("gh");
            cx.notify();
            await work;
            cx.notify();
          }),
        )
        .child(store.busy.gh ? "Retrying…" : "Retry"),
    );
}

function renderProblem(kind: string, text: string, t: Theme): Element {
  return div()
    .id(`wq-problem-${kind}`)
    .px(4)
    .text_size(11)
    .text_color(t.dim!)
    .tooltip(text)
    .truncate()
    .child(text);
}

function renderSectionHead(
  id: string,
  label: string,
  count: number,
  kinds: readonly FeedKind[],
  t: Theme,
): Element {
  const busy = kinds.some((k) => Boolean(store.busy[k]));
  const error = kinds.map((k) => store.errors[k]).find(Boolean);
  return h_flex()
    .id(`wq-head-${id}`)
    .flex_none()
    .h(22)
    .mt(6)
    .px(4)
    .gap(6)
    .items_center()
    .text_size(11.5)
    .font_semibold()
    .text_color(t.muted!)
    .cursor_pointer()
    .tooltip(
      [
        error && `${label}: ${error}`,
        ...kinds.map((k) => store.at[k] && `Updated ${ago(Date.now() - store.at[k]!)} ago`),
        "Click to refresh",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .hover((s) => s.text_color(t.foreground!))
    .on_click((_e, cx) => {
      for (const k of kinds)
        cx.spawn(async (cx) => {
          const work = refresh(k);
          cx.notify();
          await work;
          cx.notify();
        });
    })
    .child(label)
    .when(count > 0, (el) => el.child(div().font_normal().text_color(t.dim!).child(String(count))))
    .child(div().flex_1())
    .when(busy, (el) => el.child(svg(ICON("spinner")).size(11).text_color(t.dim!).spin(900)))
    .when(!busy && Boolean(error), (el) =>
      el.child(div().text_color(t.blocked!).font_normal().child("!")),
    );
}

function renderFold(
  id: string,
  label: string,
  open: boolean,
  t: Theme,
  toggle: () => void,
): Element {
  return h_flex()
    .id(`wq-fold-${id}`)
    .flex_none()
    .h(24)
    .px(10)
    .gap(6)
    .items_center()
    .rounded(6)
    .text_size(11.5)
    .text_color(t.dim!)
    .cursor_pointer()
    .hover((s) => s.bg(t.background!).text_color(t.muted!))
    .on_click((_e, cx) => {
      toggle();
      cx.notify();
    })
    .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(11))
    .child(label);
}

function renderCard(
  c: WorkCard,
  t: Theme,
  ps: readonly PaneInfo[],
  tab: WorkTab,
  quiet = false,
): Element {
  const tone = (name: string): Color => t[name] ?? t.muted!;
  const at = spaceFor(c, ps);
  const status = (at?.space as SpaceInfo & { status?: string })?.status ?? (at ? "idle" : null);
  const dim = Boolean(c.team) || quiet;
  const h = c.highlight;
  const alarm = h.tone === "blocked";
  const chip = (text: string, color: Color) =>
    div()
      .flex_none()
      .px(5)
      .rounded(4)
      .bg(`${color}22`)
      .text_size(10.5)
      .text_color(color)
      .child(text);
  const top = h_flex()
    .h(16)
    .gap(6)
    .items_center()
    .text_size(11)
    .font_medium()
    .when(h.priority === "urgent", (el) => el.child(chip("Urgent", t.blocked!)))
    .when(h.priority === "high", (el) => el.child(chip("High", t.muted!)))
    .when(alarm, (el) => el.child(div().size(6).flex_none().rounded(3).bg(t.blocked!)))
    .child(
      div()
        .text_color(alarm ? t.foreground! : tone(h.tone))
        .truncate()
        .child(h.text),
    )
    .child(div().flex_1())
    .when(Boolean(status) && Boolean(at), (el) => el.child(renderDot(status!, at!, t)));
  const meta = h_flex()
    .h(16)
    .gap(6)
    .items_center()
    .text_size(11)
    .child(div().flex_none().text_color(t.muted!).child(c.where))
    .when(Boolean(c.who), (el) =>
      el.child(div().min_w(0).truncate().text_color(t.dim!).child(`· ${c.who}`)),
    )
    .child(div().flex_1())
    .children(c.signals.map((s) => renderSignal(s, t)));
  return v_flex()
    .id(`wq-${c.key}`)
    .flex_none()
    .px(10)
    .py(8)
    .gap(3)
    .rounded(8)
    .bg(t.background!)
    .cursor_pointer()
    .hover((s) => s.bg(t.selected!))
    .on_click((_e, cx) => cx.open_url(c.url))
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      openOverlay({
        mod: "workqueue",
        kind: "popup",
        width: 240,
        height: 204,
        props: { menu: c, tab },
      });
    })
    .child(top)
    .child(
      div()
        .max_h(34)
        .overflow_hidden()
        .whitespace_normal()
        .line_height("17px")
        .text_size(12.5)
        .text_color(dim ? t.muted! : t.foreground!)
        .tooltip(c.title)
        .child(c.title),
    )
    .child(meta);
}

function renderDot(status: string, at: { space: SpaceInfo; cwd: string }, t: Theme): Element {
  const mark =
    status === "working"
      ? svg(ICON("spinner")).size(10).text_color(t.working!).spin(900)
      : div()
          .size(6)
          .rounded(3)
          .bg(status === "idle" ? t.dim! : (t[status] ?? t.dim!));
  return h_flex()
    .id(`wq-dot-${at.space.id}`)
    .size(16)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(4)
    .hover((s) => s.bg(t.border!))
    .tooltip(`${at.space.name}: ${status}`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      run("space.select", { id: at.space.id });
    })
    .child(mark);
}

function renderSignal(s: CardSignal, t: Theme): Element {
  const color: Color = (s.tone ? t[s.tone] : undefined) ?? t.dim!;
  const icon = (path: string, text?: number) =>
    h_flex()
      .flex_none()
      .gap(2)
      .items_center()
      .text_color(color)
      .tooltip(s.tip ?? "")
      .child(svg(path).size(11))
      .when(text !== undefined, (el) => el.child(String(text)));
  switch (s.kind) {
    case "ci":
      return icon(ICON(s.state === "failing" ? "x" : s.state === "pending" ? "clock" : "check"));
    case "diff":
      return div()
        .flex_none()
        .text_color(t.dim!)
        .tooltip("Lines added and removed")
        .child(`+${s.added} −${s.removed}`);
    case "approved":
      return icon(ICON("circle-check"), s.count);
    case "changes":
      return icon(ICON("square-pen"), s.count);
    case "threads":
      return icon(OWN("message"), s.count);
    default:
      return div()
        .flex_none()
        .text_color(color)
        .tooltip(s.tip ?? "")
        .child(s.text);
  }
}

export interface MenuCallbacks {
  busy: string | null;
  picking: "worktree" | "agent" | "background" | null;
  setPicking: (mode: "worktree" | "agent" | "background", cx: Context) => void;
  needsPick: (card: WorkCard) => boolean;
  act: (id: string, cx: Context, work: () => Promise<void>) => void;
  enter: (card: WorkCard, repo: string | null, agent: boolean, focus?: boolean) => Promise<void>;
}

interface MenuItem {
  id: string;
  path?: string;
  icon?: string;
  label: string;
  click: (_e: unknown, cx: Context) => void;
}

export function renderMenu(t: Theme, c: WorkCard, cb: MenuCallbacks): Element {
  if (cb.picking) return renderPicker(t, c, cb);
  const pr = c.kind !== "linear";
  const overlayId = (props() as { overlay?: string } | null)?.overlay ?? "";
  const go =
    (id: "worktree" | "agent" | "background", agent: boolean, focus = true) =>
    (_e: unknown, cx: Context) => {
      if (cb.needsPick(c)) {
        cb.setPicking(id, cx);
        return;
      }
      cb.act(id, cx, () => cb.enter(c, null, agent, focus));
    };
  const copy = (text: string) => (_e: unknown, cx: Context) => {
    cx.write_to_clipboard(text);
    closeOverlay(overlayId);
  };
  const items: MenuItem[] = [
    {
      id: "open",
      path: "mods/nested-spaces/open.svg",
      label: pr ? "Open in browser" : "Open in Linear",
      click: (_e, cx) => {
        cx.open_url(c.url);
        closeOverlay(overlayId);
      },
    },
    {
      id: "worktree",
      icon: "folder",
      label: pr ? "Open worktree" : "Start worktree in…",
      click: go("worktree", false),
    },
    { id: "agent", icon: "terminal", label: "Start agent in worktree", click: go("agent", true) },
    {
      id: "background",
      icon: "terminal",
      label: "Start agent in background",
      click: go("background", true, false),
    },
    ...(c.branch
      ? [{ id: "branch", icon: "git-branch", label: "Copy branch", click: copy(c.branch) }]
      : []),
    pr
      ? { id: "url", icon: "files", label: "Copy URL", click: copy(c.url) }
      : { id: "id", icon: "files", label: "Copy ID", click: copy(c.id) },
  ];
  return v_flex()
    .w_full()
    .p(6)
    .gap(1)
    .bg(t.popover!)
    .text_size(12)
    .child(
      div()
        .px(8)
        .pt(3)
        .pb(5)
        .truncate()
        .text_size(11)
        .text_color(t.dim!)
        .child(pr ? c.where : `${c.id} · ${c.title}`),
    )
    .children(
      items.map((i) =>
        h_flex()
          .id(`wq-menu-${i.id}`)
          .h(30)
          .flex_none()
          .px(8)
          .gap(9)
          .items_center()
          .rounded(6)
          .text_color(cb.busy && cb.busy !== i.id ? t.dim! : t.foreground!)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover!))
          .on_click(i.click)
          .child(
            svg(i.path ?? ICON(i.icon!))
              .size(13)
              .text_color(t.muted!),
          )
          .child(div().flex_1().child(i.label))
          .when(cb.busy === i.id, (el) => el.child(spinner(t))),
      ),
    );
}

function renderPicker(t: Theme, c: WorkCard, cb: MenuCallbacks): Element {
  const clones = workClones();
  const linked = clones.find((k) => k.repo === c.repo);
  const rows = linked ? [linked, ...clones.filter((k) => k !== linked)] : clones;
  const agent = cb.picking !== "worktree";
  const focus = cb.picking !== "background";
  const idLabel = c.kind === "linear" ? c.id : c.where;
  return v_flex()
    .w_full()
    .h(222)
    .p(6)
    .gap(1)
    .bg(t.popover!)
    .text_size(12)
    .child(
      div().px(8).pt(3).pb(5).text_size(11).text_color(t.dim!).child(`${idLabel} in which repo?`),
    )
    .child(
      v_flex()
        .id("wq-pick")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .children(
          rows.map((k) =>
            h_flex()
              .id(`wq-pick-${k.repo}`)
              .h(28)
              .flex_none()
              .px(8)
              .gap(8)
              .items_center()
              .rounded(6)
              .text_color(cb.busy && cb.busy !== k.repo ? t.dim! : t.foreground!)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover!))
              .on_click((_e, cx) => cb.act(k.repo, cx, () => cb.enter(c, k.path, agent, focus)))
              .child(div().flex_1().truncate().child(base(k.repo)))
              .when(k === linked, (el) =>
                el.child(div().text_size(10.5).text_color(t.dim!).child(`PR #${c.number}`)),
              )
              .when(cb.busy === k.repo, (el) => el.child(spinner(t))),
          ),
        )
        .when(!rows.length, (el) =>
          el.child(div().px(8).py(6).text_color(t.dim!).child("No work repos cloned here.")),
        ),
    );
}
