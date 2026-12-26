// Sidebar structural views: repo tabs/cards, checkout bars, machine notices, action bars, and rail mode.
import { div, svg, type Color, type Context, type Element, type MouseButtonEvent } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { machines, openOverlay, run, spaces } from "herdr";
import { moved } from "../../../shared/drop.ts";
import { distroOf, shortHome } from "../../../shared/platform.ts";
import { writeStorage } from "../../../shared/storage.ts";
import type { Theme } from "../../../shared/ui.ts";
import { agentName } from "../agent-name.ts";
import {
  commitBits,
  fill,
  gitTip,
  ICON,
  iconButton,
  landedChip,
  lineBits,
  OWN,
  pic,
  PINE,
  prChip,
  soft,
  statusOf,
} from "../chips.ts";
import type { DragController } from "../drag.ts";
import { landingChip } from "../landing.ts";
import { rebuiltMachine } from "../model.pure.ts";
import { foldedParts, mix } from "../sidebar-logic.ts";
import type {
  AgentNode,
  CheckoutModel,
  HueFn,
  MachineInfo,
  RepoModel,
  SidebarAgent,
  SidebarModel,
  SidebarState,
  VisibleCheckout,
} from "../types.ts";
import {
  renderAgentRow,
  renderChildRow,
  renderHelperRow,
  renderShellRow,
  shows,
  type RowCallbacks,
} from "./rows.ts";

const FOLD_MS = 160;
const NO_PR = new Set(["main", "master", "(detached)"]);

export interface ChromeCallbacks extends RowCallbacks {
  openNewSpace: (kind?: "popup" | "dialog") => void;
  openAgentMenu: (props: Record<string, unknown>) => void;
  cleanUp: () => void;
  reconnect: (machine: MachineInfo, cx: Context) => void;
  toggleOpen: (key: string, cx: Context) => void;
}

/** Bottom action bar of the expanded sidebar: New space, wt clean-up count, Add machine, Settings. */
export function renderActions(state: SidebarState, t: Theme, cb: ChromeCallbacks): Element {
  const left = Object.values(state.leftBehind).reduce((sum, n) => sum + n, 0);
  return h_flex()
    .flex_none()
    .h(36)
    .px(4)
    .gap(2)
    .items_center()
    .rounded(10)
    .bg(t.background!)
    .child(
      h_flex()
        .id("new-space")
        .h(28)
        .flex_none()
        .pl(7)
        .pr(10)
        .gap(8)
        .rounded(6)
        .items_center()
        .text_size(12.5)
        .font_medium()
        .text_color(t.foreground!)
        .cursor_pointer()
        .hover((el) => el.bg(`${t.foreground!}26`))
        .tooltip("New space: a recent repo, a project or home, on any host")
        .on_click(() => cb.openNewSpace())
        .child(svg(ICON("plus")).size(14).text_color(t.muted!))
        .child("New space"),
    )
    .child(div().flex_1())
    .when(left > 0, (el) =>
      el.child(
        h_flex()
          .id("sidebar-clean-up")
          .h(28)
          .flex_none()
          .px(7)
          .gap(5)
          .items_center()
          .rounded(6)
          .text_size(12)
          .text_color(t.muted!)
          .cursor_pointer()
          .hover((b) => b.bg(`${t.foreground!}26`).text_color(t.foreground!))
          .tooltip(
            `${left} landed ${left === 1 ? "worktree" : "worktrees"} left open. Pick which to close`,
          )
          .on_click(() => cb.cleanUp())
          .child(svg(OWN("tree")).size(13))
          .child(String(left)),
      ),
    )
    .child(
      iconButton(
        t,
        {
          id: "sidebar-add-machine",
          icon: OWN("server-plus"),
          size: 14,
          tip: "Add machine",
          width: 30,
          height: 28,
        },
        () => run("mod.open", { name: "machine-add" }),
      ),
    )
    .child(
      iconButton(
        t,
        {
          id: "sidebar-settings",
          icon: ICON("settings"),
          size: 14,
          tip: "Settings",
          width: 30,
          height: 28,
        },
        () => run("app.settings"),
      ),
    );
}

/** Machine status banners shown above the repo list when a remote machine needs attention. */
export function renderNotices(
  state: SidebarState,
  name: string,
  hue: Color,
  t: Theme,
  cb: ChromeCallbacks,
): Element[] {
  const repair = state.reconnecting[name];
  const machine = state.machines.find((k) => k.name === name) ?? repair?.machine;
  const connected = machine?.state === "connected";
  const rebuilt = rebuiltMachine(machine) || Boolean(repair);

  const line = (
    kind: string,
    {
      text,
      tip,
      loud,
      action,
      click,
    }: {
      text: string;
      tip?: string;
      loud?: boolean;
      action?: string;
      click?: (cx: Context) => void;
    },
  ) =>
    h_flex()
      .id(`machine-${kind}-${name}`)
      .h(34)
      .flex_none()
      .pl(10)
      .pr(5)
      .gap(8)
      .items_center()
      .rounded(8)
      .bg(t.background!)
      .text_size(12.5)
      .text_color(loud ? soft(t.blocked!, t) : t.muted!)
      .when(Boolean(tip), (el) => el.tooltip(tip!))
      .child(
        svg(ICON("server"))
          .size(13)
          .flex_none()
          .text_color(loud ? t.blocked! : soft(hue, t)),
      )
      .child(div().flex_1().min_w(0).truncate().child(`${name} ${text}`))
      .when(Boolean(action), (el) =>
        el.child(
          h_flex()
            .id(`machine-${kind}-act-${name}`)
            .h(24)
            .flex_none()
            .px(9)
            .items_center()
            .rounded(6)
            .bg(t.selected!)
            .text_size(12)
            .text_color(t.foreground!)
            .cursor_pointer()
            .hover((b) => b.bg(`${t.foreground!}26`))
            .on_click((_e, cx) => click?.(cx))
            .child(action!),
        ),
      );

  const out: Element[] = [];
  if (rebuilt && machine)
    out.push(
      line("connect", {
        text: repair?.error ? `didn't connect: ${repair.error}` : "was rebuilt or replaced",
        tip: repair?.error || "Another core answers at this machine's address",
        loud: true,
        action: repair?.busy ? "Connecting…" : "Connect",
        click: (cx) => cb.reconnect(machine, cx),
      }),
    );
  else if (machine?.state === "needs_login") {
    const login = `hc machine login ${name}`;
    out.push(
      line("login", {
        text: "needs a login",
        tip: `Run: ${login}`,
        loud: true,
        action: state.copiedLogin === login ? "Copied" : "Copy command",
        click: (cx) => {
          cx.write_to_clipboard(login);
          state.copiedLogin = login;
          cx.notify();
        },
      }),
    );
  } else if (!connected)
    out.push(
      line("state", {
        text: `is ${(machine?.state ?? "asleep").replace(/_/g, " ")}`,
        tip: machine?.why,
      }),
    );
  else if (machines().find((k) => k.name === name)?.layout === "loading")
    out.push(line("loading", { text: "is loading…" }));

  if (machine?.keeps_running_after_logout === false)
    out.push(
      line("logout", {
        text: "stops agents when you disconnect",
        loud: true,
        action: "Fix",
        click: () => openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }),
      }),
    );
  return out;
}

/** One checkout: its bar over its agent trees, shells, and settled rows. */
export function renderCard(
  state: SidebarState,
  dnd: DragController,
  cb: ChromeCallbacks,
  r: RepoModel,
  c: CheckoutModel,
  hue: Color,
  t: Theme,
  now: number,
  visible: VisibleCheckout[],
  order: string[],
  keys: readonly string[],
  { first, last }: { first: boolean; last: boolean },
): Element {
  const g = c.git;
  const id = `card-${c.key}`;
  const pr = g ? (state.prs[c.key] ?? null) : null;
  const landing = landingChip(state.landings[c.key], g);
  if (g && !NO_PR.has(g.branch))
    visible.push({ key: c.key, on: r.machine, top: g.top, branch: g.branch });
  const name = g ? g.branch : shortHome(c.top) || r.name;

  const line = h_flex()
    .id(`line-${c.key}`)
    .h(29)
    .flex_none()
    .pl(10)
    .pr(4)
    .gap(8)
    .items_center()
    .bg(fill(hue, t))
    .border_b(1)
    .border_color(t.background!)
    .when(first, (el) => el.rounded_tr(8))
    .tooltip(
      g
        ? `${g.branch} · ${g.linked ? g.top : `${r.name} (main checkout)`}\n${gitTip(g)}\nLine counts compare tracked files against HEAD, including staged and unstaged changes.`
        : c.top || r.name,
    )
    .child(
      h_flex()
        .w(16)
        .h(18)
        .flex_none()
        .justify_center()
        .items_center()
        .child(
          g?.linked
            ? svg(OWN("tree"))
                .size(15)
                .text_color(mix(PINE, t.foreground!, 0.85))
            : svg(ICON(g ? "git-branch" : "folder"))
                .size(11)
                .text_color(soft(hue, t)),
        ),
    )
    .child(
      div()
        .flex_shrink(1)
        .min_w(0)
        .truncate()
        .text_size(12)
        .font_semibold()
        .text_color(t.foreground!)
        .child(name),
    )
    .when(Boolean(g) && ((g?.ahead ?? 0) > 0 || (g?.behind ?? 0) > 0), (el) =>
      el.child(commitBits(g, t)),
    )
    .child(div().flex_1())
    .when(Boolean(g), (el) => el.child(lineBits(g, t)))
    .when(Boolean(landing), (el) => el.child(landedChip(c.key, landing!, t)))
    .when(Boolean(pr), (el) => el.child(prChip(pr!, t)))
    .child(
      h_flex()
        .flex_none()
        .child(
          iconButton(
            t,
            { id: `add-${c.key}`, icon: ICON("plus"), tip: "New agent or shell here" },
            () => cb.openAgentMenu({ space: c.space, folder: c.top, repo: `${r.name} · ${name}` }),
          ),
        )
        .child(
          iconButton(
            t,
            { id: `open-${c.key}`, icon: OWN("open"), size: 11, tip: "Open in…" },
            () => {
              const machine = state.machines.find((k) => k.name === r.machine);
              openOverlay({
                mod: "open-in",
                kind: "popup",
                width: 230,
                height: 259,
                props: {
                  machine: r.machine,
                  host: machine?.host ?? machine?.target ?? r.machine,
                  distro: distroOf(machine) ?? null,
                  folder: c.top,
                  branch: g?.branch ?? null,
                  space: c.space,
                  pr: pr ? { number: pr.number, url: pr.url } : null,
                },
              });
            },
          ),
        ),
    );

  const rd = dnd.rowDrag;
  const dragging = rd?.over != null && c.rows[rd.from]?.a.address === rd.id;
  const shown = dragging && rd && rd.over !== null ? moved(c.rows, rd.from, rd.over) : c.rows;
  const rows: Element[] = [];
  const under = c.shells.length + c.settled.length > 0;
  const add = (
    n: AgentNode,
    into: ((end: boolean) => Element)[],
    grab?: (e: MouseButtonEvent, cx: Context) => void,
  ) => {
    order.push(n.a.address);
    into.push((end) => renderAgentRow(n, t, now, cb, { grab: grab ?? null, end }));
    if (state.open.has(`chip-${n.a.address}`)) {
      for (const child of n.children ?? [])
        into.push((end) => renderChildRow(child, n.a, n.depth + 1, t, now, end));
      for (const k of n.helpers) into.push((end) => renderHelperRow(k, n.depth + 1, t, end));
    }
    n.kids.forEach((k) => add(k, into));
  };
  const bottom = last && !under ? shown.at(-1)?.a.address : null;
  for (const n of shown) {
    const address = n.a.address;
    const inner: ((end: boolean) => Element)[] = [];
    add(n, inner, (e, cx) => dnd.grabRow(e, cx, c.rows, address));
    rows.push(
      v_flex()
        .id(`block-${address}`)
        .flex_none()
        .when(dragging && rd?.id === address, (el) => el.opacity(0.6))
        .on_size_change((size) => {
          state.rowSizes[address] = size.height;
        })
        .children(inner.map((row, i) => row(address === bottom && i === inner.length - 1))),
    );
  }

  const extra = (
    kind: string,
    count: number,
    label: string,
    icon: string,
    items: () => Element[],
    end: boolean,
  ): Element[] => {
    const key = `${kind}-${c.key}`;
    const open = state.open.has(key);
    return [
      h_flex()
        .id(key)
        .h(26)
        .flex_none()
        .pl(10)
        .pr(9)
        .gap(8)
        .items_center()
        .when(end && !open, (el) => el.rounded_b(8))
        .text_size(11.5)
        .text_color(t.muted!)
        .cursor_pointer()
        .hover((el) => el.bg(t.hover!).text_color(t.foreground!))
        .on_click((_e, cx) => cb.toggleOpen(key, cx))
        .child(
          h_flex()
            .w(16)
            .flex_none()
            .justify_center()
            .child(svg(ICON(icon)).size(11)),
        )
        .child(`${count} ${label}`)
        .child(div().flex_1())
        .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(10)),
      ...(open ? items() : []),
    ];
  };

  return dnd
    .dropTarget(v_flex(), "checkout", r.id, c.key, keys)
    .id(id)
    .flex_none()
    .child(dnd.dragSource(line, "checkout", r.id, c.key))
    .children(rows)
    .when(c.shells.length > 0, (el) =>
      el.children(
        c.shells.map((p, i) =>
          renderShellRow(p, t, now, last && !c.settled.length && i === c.shells.length - 1),
        ),
      ),
    )
    .when(c.settled.length > 0, (el) =>
      el.children(
        extra(
          "settled",
          c.settled.length,
          "settled",
          "check",
          () =>
            c.settled.map((a, i) =>
              renderAgentRow({ a, depth: 1, helpers: [], kids: [], settled: true }, t, now, cb, {
                end: last && i === c.settled.length - 1,
              }),
            ),
          last,
        ),
      ),
    );
}

/** One repository: its machine/name tab over its foldable card of checkouts. */
export function renderRepo(
  state: SidebarState,
  dnd: DragController,
  cb: ChromeCallbacks,
  r: RepoModel,
  hue: Color,
  t: Theme,
  now: number,
  visible: VisibleCheckout[],
  order: string[],
  ids: readonly string[],
): Element {
  const { folded, shells } = r;
  const scope = folded ? "folded" : "open";
  const settled = r.checkouts.reduce((n, c) => n + c.settled.length, 0);
  const main = r.checkouts[0];
  const gitDir = r.checkouts.find((c) => c.git)?.git?.repo;
  const common = gitDir ? (JSON.parse(gitDir) as [string | null, string])[1] : "";
  const mainFolder = common.endsWith("/.git") ? common.slice(0, -5) : main?.top;
  const activeSpace = spaces().find((s) => s.active)?.id;
  const active =
    folded && Boolean(activeSpace) && r.checkouts.some((c) => c.spaces.includes(activeSpace!));
  const ground = active ? t.selected! : t.background!;

  const tab = h_flex()
    .id(`repo-${r.id}`)
    .h(26)
    .flex_shrink(1)
    .min_w(0)
    .pr(4)
    .items_center()
    .rounded_t(8)
    .when(folded, (el) => el.rounded_b(8))
    .bg(ground)
    .cursor_pointer()
    .tooltip(`${main?.top || r.name}\non ${r.machine ?? "this computer"}`)
    .on_click((_e, cx) => {
      if (folded) {
        state.foldedRepos.delete(r.id);
        state.openedRepos.add(r.id);
        state.opened = r.id;
      } else {
        state.foldedRepos.add(r.id);
        state.openedRepos.delete(r.id);
      }
      writeStorage(localStorage, "repos.folded", [...state.foldedRepos]);
      writeStorage(localStorage, "repos.opened", [...state.openedRepos]);
      cx.notify();
    })
    .child(
      h_flex()
        .h(26)
        .flex_none()
        .pl(10)
        .pr(9)
        .gap(6)
        .items_center()
        .rounded_tl(8)
        .when(folded, (el) => el.rounded_bl(8))
        .bg(fill(hue, t))
        .text_size(12)
        .text_color(soft(hue, t))
        .child(
          h_flex()
            .w(16)
            .flex_none()
            .justify_center()
            .child(svg(ICON(r.machine ? "server" : "monitor")).size(13)),
        )
        .when(Boolean(r.machine), (el) => el.child(r.machine!)),
    )
    .child(
      div()
        .flex_shrink(1)
        .min_w(0)
        .pl(10)
        .pr(6)
        .truncate()
        .text_size(13)
        .font_semibold()
        .text_color(t.foreground!)
        .child(r.name),
    )
    .child(
      iconButton(
        t,
        {
          id: `repo-add-${r.id}`,
          icon: ICON("plus"),
          tip: "New in this repo: agent, shell, worktree",
        },
        () =>
          cb.openAgentMenu({
            space: r.target,
            folder: mainFolder,
            repo: r.name,
            from: gitDir ? { machine: r.machine, folder: mainFolder, repo: r.name } : null,
          }),
      ),
    );

  const head = h_flex()
    .flex_none()
    .items_end()
    .gap(8)
    .child(dnd.dragSource(tab, "repo", scope, r.id))
    .child(div().flex_1())
    .when(folded, (el) =>
      el.child(
        h_flex()
          .flex_none()
          .h(26)
          .pr(10)
          .gap(8)
          .items_center()
          .text_size(12)
          .children(
            foldedParts(r.counts, shells, settled).map((part) =>
              div()
                .text_color(part.state ? soft(t[part.state] ?? t.dim!, t) : t.muted!)
                .child(part.text),
            ),
          ),
      ),
    );

  const box = dnd
    .dropTarget(v_flex(), "repo", scope, r.id, ids)
    .id(`repo-box-${r.id}`)
    .flex_none()
    .child(head);
  const keys = r.checkouts.map((c) => c.key);
  const last = r.checkouts.length - 1;
  const [seen, keyed] = folded ? [[], []] : [visible, order];
  const height = folded ? 0 : state.cardSizes[r.id];

  return box.child(
    div()
      .id(`repo-fold-${r.id}`)
      .flex_none()
      .overflow_hidden()
      .when(height !== undefined, (el) => el.h(height!))
      .transition("height", { duration: FOLD_MS, easing: "ease-out" })
      .child(
        v_flex()
          .id(`repo-card-${r.id}`)
          .flex_none()
          .rounded(8)
          .rounded_tl(0)
          .bg(t.background!)
          .on_size_change((size, cx) => {
            if (state.cardSizes[r.id] === size.height) return;
            state.cardSizes[r.id] = size.height;
            cx.notify();
          })
          .children(
            dnd.marked(
              "checkout",
              r.id,
              keys,
              r.checkouts.map((c, i) =>
                renderCard(state, dnd, cb, r, c, hue, t, now, seen, keyed, keys, {
                  first: i === 0,
                  last: i === last,
                }),
              ),
              t,
            ),
          ),
      ),
  );
}

/** Narrow icon-rail mode of the sidebar. */
export function renderRail(
  m: SidebarModel,
  hostList: readonly (string | null)[],
  hue: HueFn,
  t: Theme,
  order: string[],
  cb: ChromeCallbacks,
): Element {
  const cell = (a: SidebarAgent, sub: boolean) => {
    const on = shows(a.address);
    const status = statusOf(a.status);
    return h_flex()
      .id(`rail-${a.address}`)
      .relative()
      .w(32)
      .h(sub ? 24 : 28)
      .flex_none()
      .rounded(6)
      .justify_center()
      .items_center()
      .when(on, (el) => el.bg(t.selected!))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover!)))
      .tooltip(agentName(a) || a.program?.name || a.address)
      .on_click(() => run("agent.focus", { terminal: a.address }))
      .child(pic(t, a, sub ? 11 : 14))
      .child(
        div()
          .absolute()
          .right(3)
          .bottom(3)
          .size(6)
          .rounded(3)
          .bg(t[status] ?? t.dim!),
      );
  };
  const cells: Element[] = [];
  for (const name of hostList) {
    const repos = m.hosts.get(name) ?? [];
    if (!repos.length) continue;
    cells.push(
      h_flex()
        .size(22)
        .mt(6)
        .flex_none()
        .rounded(6)
        .bg(`${hue(name)}2E`)
        .items_center()
        .justify_center()
        .tooltip(name ?? "This computer")
        .child(
          svg(ICON(name ? "server" : "monitor"))
            .size(12)
            .text_color(hue(name)),
        ),
    );
    const add = (n: AgentNode) => {
      order.push(n.a.address);
      cells.push(cell(n.a, n.depth > 1));
      n.kids.forEach(add);
    };
    for (const r of repos) for (const c of r.checkouts) c.rows.forEach(add);
  }
  return v_flex()
    .size_full()
    .min_h(0)
    .gap(8)
    .items_center()
    .child(
      div()
        .id("rail-new-space")
        .size(30)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(7)
        .border(1)
        .border_color(t.selected!)
        .bg(t.background!)
        .text_color(t.muted!)
        .hover((s) => s.text_color(t.foreground!))
        .tooltip("New space")
        .on_click(() => cb.openNewSpace())
        .child(svg(ICON("plus")).size(14)),
    )
    .child(
      v_flex()
        .id("rail-scroll")
        .flex_1()
        .min_h(0)
        .gap(2)
        .items_center()
        .overflow_y_scrollbar()
        .children(cells),
    )
    .child(renderRailActions(t));
}

function renderRailActions(t: Theme): Element {
  return v_flex()
    .flex_none()
    .h(76)
    .p(4)
    .gap(8)
    .rounded(10)
    .bg(t.background!)
    .border(1)
    .border_color(t.border!)
    .children(
      [
        {
          id: "sidebar-settings",
          icon: ICON("settings"),
          label: "Settings",
          action: () => run("app.settings"),
        },
        {
          id: "sidebar-add-machine",
          icon: OWN("server-plus"),
          label: "Add machine",
          action: () => run("mod.open", { name: "machine-add" }),
        },
      ].map((item) =>
        h_flex()
          .id(item.id)
          .h(32)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(6)
          .text_color(t.muted!)
          .hover((el) => el.bg(t.hover!).text_color(t.foreground!))
          .cursor_pointer()
          .tooltip(item.label)
          .on_click(item.action)
          .child(svg(item.icon).size(14).flex_none()),
      ),
    );
}
