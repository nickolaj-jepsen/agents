// The sidebar: every repo, on any machine, then one row with New space and the rest. A repo is
// a folder: its tab says which machine it is on and its name, and the card under it holds its
// checkouts, each a bar with its branch, git counters, whether it landed, PR, new agent and
// open-in, over its agents and shells. A bar has the machine's color, and a worktree's a cyan
// tree on it.
// Rows keep their place whatever their status; ctrl-shift-j shows the agent that has needed
// you longest.
import { plainText } from "@agents/herdr/ask.ts";
import { View, type Context, type Element } from "gpui-kit";
import { ScrollHandle, v_flex } from "gpui-base";
import {
  agents,
  checking,
  focused,
  layout,
  nextCommand,
  openOverlay,
  panes,
  run,
  setAgentOrder,
  spaces,
  terminals,
} from "herdr";
import { answerAction, askOf } from "../../shared/answer.ts";
import { readShared, writeShared } from "../../shared/bus.ts";
import { findNode as find } from "../../shared/layout.ts";
import {
  isArray,
  isObject,
  isObjectOfObjects,
  readStorage,
  writeStorage,
} from "../../shared/storage.ts";
import { colors } from "../../shared/ui.ts";
import { agentName } from "./agent-name.ts";
import { HUES } from "./chips.ts";
import { DragController } from "./drag.ts";
import { buildSidebarModel, computeRecentRepos, where } from "./model.pure.ts";
import { activeChild, machineHues } from "./sidebar-logic.ts";
import type {
  HueFn,
  ReconnectState,
  SidebarAgent,
  SidebarModel,
  SidebarState,
  SidebarTerminal,
  StatusSince,
  VisibleCheckout,
} from "./types.ts";
import {
  renderActions,
  renderNotices,
  renderRail,
  renderRepo,
  type ChromeCallbacks,
} from "./views/chrome.ts";
import { SidebarWork, WT_EVERY, WT_FIRST } from "./work.ts";

// The sidebar's rail goes by its width, not a flag: the header's toggle narrows it.
const narrow = (): boolean => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

export default class Spaces extends View {
  private state!: SidebarState;
  private dnd!: DragController;
  private work!: SidebarWork;
  private scroll!: ScrollHandle;

  init(_props: unknown, cx: Context): void {
    const reconnecting = readStorage<Record<string, ReconnectState>>(
      localStorage,
      "machines.reconnecting",
      {},
      isObjectOfObjects,
    );
    for (const entry of Object.values(reconnecting)) entry.busy = false;

    this.state = {
      git: {},
      landings: {},
      landQueue: new Set(),
      checked: {},
      unsure: new Set(),
      pending: new Set(),
      busy: {},
      ready: {},
      at: {},
      watching: new Map(),
      seen: Object.fromEntries(spaces().map((s) => [s.id, 0])),
      given: readStorage(localStorage, "spaces.named", {}, isObject),
      renaming: {},
      machines: [],
      machineColors: {},
      reconnecting,
      foldedRepos: new Set(readStorage<string[]>(localStorage, "repos.folded", [], isArray)),
      openedRepos: new Set(readStorage<string[]>(localStorage, "repos.opened", [], isArray)),
      failedAt: readStorage<Record<string, number>>(localStorage, "bg.failedAt", {}, isObject),
      expired: new Set(),
      since: readStorage<Record<string, StatusSince>>(localStorage, "status.since", {}, isObject),
      prs: {},
      prChecked: {},
      prQueue: [],
      visible: [],
      open: new Set(),
      repoOrder: readStorage<string[]>(localStorage, "order.repos", [], isArray),
      checkoutOrder: readStorage<Record<string, string[]>>(
        localStorage,
        "order.checkouts",
        {},
        isObject,
      ),
      agentOrder: readStorage<string[]>(localStorage, "order.agents", [], isArray),
      cardSizes: {},
      rowSizes: {},
      needs: [],
      leftBehind: {},
      leftAt: Date.now() - WT_EVERY + WT_FIRST,
      tick: Date.now(),
      openKey: "",
      copiedLogin: null,
      waiting: false,
      refreshing: false,
      landBusy: false,
      prBusy: false,
      leftBusy: false,
      revealed: null,
      revealedAt: -1,
      opened: null,
    };
    this.dnd = new DragController(this.state, localStorage);
    this.work = new SidebarWork(this.state);
    this.scroll = ScrollHandle.new();

    if (checking()) return; // `herdr-app check` runs init() for real: start nothing
    this.work.refreshMachines(cx);
    cx.timer.every(15000, (cx) => this.work.refreshMachines(cx));
    cx.timer.every(250, (cx) => this.work.checkNew(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        // The palette entries of mod.json name these: src/lib/palette.spec.ts keeps them in step.
        switch (command) {
          case "new-space":
            this.openNewSpace("dialog");
            break;
          case "open-from":
            this.openFromActive("dialog");
            break;
          case "work-queue":
            run("layout.select", { stack: "panel-body", child: "workqueue" });
            run("layout.show", { id: "panel" });
            break;
          case "next-needs":
            this.nextNeeds();
            break;
          case "answer":
            this.answerLongest();
            break;
        }
        cx.notify();
      }
    });
  }

  private cleanUp(): void {
    for (const name of Object.keys(this.state.leftBehind)) {
      const argv = ["wt", "clean", "--all"];
      const on = spaces().find((s) => (s.machine ?? "") === name);
      if (on) run("tab.new", { space: on.id, name: "wt clean", argv });
      else run("space.new", { name: "wt clean", argv, ...(name ? { machine: name } : {}) });
    }
    this.state.leftAt = Date.now() - WT_EVERY + 60000;
  }

  private nextNeeds(): void {
    const f = focused();
    const next = this.state.needs.find(
      (n) => n.a.address !== f?.agent && n.a.address !== f?.terminal,
    );
    const pick = next ?? this.state.needs[0];
    if (pick) run("agent.focus", { terminal: pick.a.address });
  }

  private answerLongest(): void {
    const pick = this.state.needs.find((n) => n.s === "blocked");
    if (!pick) return;
    const t = (terminals() as unknown as SidebarTerminal[]).find(
      (k) => k.address === pick.a.address,
    );
    const action = answerAction(t);
    if (action === "popup" && t) this.openAnswer(t as unknown as SidebarAgent, "dialog");
    else run(action === "peek" ? "terminal.peek" : "agent.focus", { terminal: pick.a.address });
  }

  private openAnswer(t: SidebarAgent, kind: "popup" | "dialog"): void {
    if (answerAction(t) !== "popup") return;
    const ask = askOf(t);
    if (!ask) return;
    const runner = t.program?.name || t.app || "Agent";
    const agent = agentName(t) || runner;
    const listed = agents().find((k) => k.address === t.address);
    const space = spaces().find((s) => s.id === (t.space ?? listed?.space))?.name;
    const who = [t.address, plainText(agent, 40), plainText(space, 40)].filter(Boolean).join(" · ");
    openOverlay({
      mod: "nested-answer",
      kind,
      width: 440,
      height: 360,
      props: { terminal: t.address, id: ask.id, ask: ask.questions[0], who },
    });
  }

  private openNewSpace(kind: "popup" | "dialog" = "popup"): void {
    openOverlay({
      mod: "new-space",
      kind,
      width: 320,
      height: 420,
      props: {
        machines: this.state.machines.filter((k) => k.state === "connected").map((k) => k.name),
      },
    });
  }

  private openFromActive(kind: "popup" | "dialog" = "popup"): void {
    const s = spaces().find((x) => x.active);
    const g = s ? this.state.git[where(s, panes())] : null;
    if (!s || !g?.repo) return;
    const [, common] = JSON.parse(g.repo) as [string | null, string];
    const folder = common.endsWith("/.git") ? common.slice(0, -5) : g.top;
    openOverlay({
      mod: "open-from",
      kind,
      width: 300,
      height: 380,
      props: { machine: s.machine, folder, repo: g.name },
    });
  }

  private openAgentMenu(props: Record<string, unknown>): void {
    openOverlay({
      mod: "repo-agent-menu",
      kind: "popup",
      width: 280,
      height: props.from ? 362 : 320,
      props,
    });
  }

  private toggle(set: Set<string>, storageKey: string | null, key: string): void {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    if (storageKey) writeStorage(localStorage, storageKey, [...set]);
  }

  private callbacks(): ChromeCallbacks {
    return {
      since: this.state.since,
      droppedAt: () => this.dnd.droppedAt,
      openAnswer: (t, kind) => this.openAnswer(t, kind),
      toggleChip: (key, cx) => {
        this.toggle(this.state.open, null, key);
        cx.notify();
      },
      toggleOpen: (key, cx) => {
        this.toggle(this.state.open, null, key);
        cx.notify();
      },
      openNewSpace: (kind) => this.openNewSpace(kind),
      openAgentMenu: (props) => this.openAgentMenu(props),
      cleanUp: () => this.cleanUp(),
      reconnect: (machine, cx) => this.work.reconnect(machine, cx),
    };
  }

  render(): Element {
    const t = colors();
    const now = Date.now();
    const sp = spaces();
    const m: SidebarModel = buildSidebarModel({
      now,
      spaces: sp,
      panes: panes(),
      agents: agents(),
      terminals: terminals() as unknown as SidebarTerminal[],
      git: this.state.git,
      seen: this.state.seen,
      expired: this.state.expired,
      since: this.state.since,
      foldedRepos: this.state.foldedRepos,
      openedRepos: this.state.openedRepos,
      repoOrder: this.state.repoOrder,
      checkoutOrder: this.state.checkoutOrder,
      agentOrder: this.state.agentOrder,
    });
    this.state.waiting = m.waiting;
    this.state.needs = m.needs;

    const recent = computeRecentRepos({
      hosts: m.hosts,
      previousKey: this.state.openKey,
      existing: readShared("repos.recent") ?? [],
      hasSpaces: sp.length > 0,
      now,
    });
    if (recent) {
      this.state.openKey = recent.key;
      writeShared("repos.recent", recent.next);
    }

    const names = [
      ...new Set([
        ...m.hosts.keys(),
        ...this.state.machines.map((k) => k.name),
        ...Object.keys(this.state.reconnecting),
      ]),
    ]
      .filter((n): n is string => Boolean(n))
      .sort();
    const hostList: (string | null)[] = [null, ...names];
    const hue = machineHues(names, this.state.machineColors, HUES);
    const visible: VisibleCheckout[] = [];
    const order: string[] = [];
    const cb = this.callbacks();

    const body = narrow()
      ? renderRail(m, hostList, hue, t, order, cb)
      : this.full(m, hostList, hue, t, now, visible, order, cb);
    this.state.visible = visible;
    setAgentOrder(order);
    return body;
  }

  private full(
    m: SidebarModel,
    hostList: readonly (string | null)[],
    hue: HueFn,
    t: ReturnType<typeof colors>,
    now: number,
    visible: VisibleCheckout[],
    order: string[],
    cb: ChromeCallbacks,
  ): Element {
    const notices = hostList
      .filter((n): n is string => Boolean(n))
      .flatMap((name) => renderNotices(this.state, name, hue(name), t, cb));
    const rows = this.dnd.marked(
      "repo",
      this.dnd.drag?.scope,
      m.repos.map((r) => r.id),
      m.repos.map((r) =>
        renderRepo(this.state, this.dnd, cb, r, hue(r.machine), t, now, visible, order, m.ids),
      ),
      t,
    );
    const showsList = m.repos.map((r) => ({ spaces: r.checkouts.flatMap((c) => c.spaces) }));
    const active = spaces().find((s) => s.active)?.id;
    const at =
      active && !this.dnd.drag && !this.dnd.rowDrag
        ? activeChild(showsList, active, notices.length)
        : -1;
    if (
      !this.dnd.drag &&
      !this.dnd.rowDrag &&
      (active !== this.state.revealed || at !== this.state.revealedAt)
    ) {
      this.state.revealed = active;
      this.state.revealedAt = at;
      if (at >= 0) this.scroll.scroll_to_item(at);
    }
    if (this.state.opened !== null) {
      const to = m.repos.findIndex((r) => r.id === this.state.opened);
      this.state.opened = null;
      if (to >= 0) this.scroll.scroll_to_item(notices.length + to);
    }
    return v_flex()
      .size_full()
      .min_h(0)
      .gap(8)
      .text_size(13)
      .on_window_mouse_move((e, cx) => this.dnd.rowMove(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.dnd.rowDrop(cx))
      .child(
        v_flex()
          .id("sidebar-scroll")
          .flex_1()
          .min_h(0)
          .gap(8)
          .overflow_y_scrollbar()
          .track_scroll(this.scroll)
          .on_size_change((_size, cx) => {
            if (this.state.revealedAt < 0) return;
            this.scroll.scroll_to_item(this.state.revealedAt);
            cx.notify();
          })
          .on_mouse_up("left", (_e, cx) => {
            if (!this.dnd.drag) return;
            this.dnd.drag = null;
            cx.notify();
          })
          .on_hover((hovered, cx) => {
            if (hovered || !this.dnd.drag) return;
            this.dnd.drag = null;
            cx.notify();
          })
          .children(notices)
          .children(rows),
      )
      .child(renderActions(this.state, t, cb));
  }
}
