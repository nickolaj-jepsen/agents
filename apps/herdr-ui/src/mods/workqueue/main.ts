// The work queue: GitHub reviews asked of you, your own PRs that need you and your
// Linear issues, as cards in the right panel, split into Work and Personal.
import { View, div, type Context, type Element } from "gpui-kit";
import { checking, closeOverlay, knownAgents, notify, panes, props, run, window } from "herdr";
import { colors } from "../../shared/ui.ts";
import { errorMessage, EVERY, refresh, spaceFor, store, worktree, type FeedKind } from "./feeds.ts";
import { startFeeds } from "./pause.ts";
import { agentCalls, task, type WorkCard, type WorkTab } from "./queue.ts";
import { renderMenu, renderPanel } from "./views.ts";

interface WorkQueueProps {
  menu?: WorkCard | null;
  feed?: boolean;
  tab?: WorkTab;
  overlay?: string;
}

export default class WorkQueue extends View {
  private menu: WorkCard | null = null;
  private feed = false;
  private tab: WorkTab = "work";
  private open = new Set<string>();
  private busy: string | null = null;
  private picking: "worktree" | "agent" | "background" | null = null;

  init(_props: unknown, cx: Context): void {
    const p = (props() ?? {}) as WorkQueueProps;
    this.menu = p.menu ?? null;
    if (this.menu) {
      this.busy = null;
      this.picking = null;
      return;
    }
    this.feed = Boolean(p.feed);
    this.tab = localStorage.getItem("tab") === "personal" ? "personal" : "work";
    this.open = new Set();
    if (checking()) return; // `herdr-app check` runs init() for real: start nothing
    if (store.feeding) return;
    store.feeding = true;
    startFeeds<Context>({
      every: (ms, fn) => cx.timer.every(ms, fn),
      visible: () => window()?.visible === true,
      intervals: EVERY,
      refresh: (kind, tcx) =>
        (tcx ?? cx).spawn(async () => {
          await refresh(kind as FeedKind);
        }),
    });
  }

  async close(): Promise<void> {
    if (!this.menu && store.feeding && this.feed) store.feeding = false;
  }

  private act(id: string, cx: Context, work: () => Promise<void>): void {
    if (this.busy) return;
    this.busy = id;
    cx.notify();
    cx.spawn(async () => {
      try {
        await work();
      } catch (e) {
        notify({ title: "Couldn't open the worktree", body: errorMessage(e), level: "error" });
      }
      closeOverlay((props() as WorkQueueProps | null)?.overlay ?? "");
    });
  }

  private async enter(
    card: WorkCard,
    repo: string | null,
    agent: boolean,
    focus = true,
  ): Promise<void> {
    const at = spaceFor(card, panes());
    let folder = at?.cwd;
    if (!folder) {
      const clone = repo ?? (card.repo ? store.clones?.[card.repo]?.[0] : undefined);
      if (!clone) throw new Error(`${card.repo ?? "The repo"} isn't cloned on this computer`);
      folder = await worktree(card, clone);
    }
    if (!agent) {
      if (at) run("space.select", { id: at.space.id });
      else run("space.new", { folder, machine: store.machine.homeMachine ?? "" });
      return;
    }
    const agentKeys = store.machine.agents;
    const propTab = (props() as WorkQueueProps | null)?.tab;
    const key = (propTab ? agentKeys[propTab] : undefined) ?? agentKeys.work;
    const known = await knownAgents({ on: store.machine.homeMachine }).catch(() => []);
    const found = known.find((a) => a.key === key);
    const argv = found?.run ?? [key];
    const calls = agentCalls({
      machine: store.machine.homeMachine,
      at: at?.space.id,
      folder,
      name: found?.name,
      argv,
      task: task(card),
      focus,
    });
    for (const [method, params] of calls) run(method, params);
  }

  private needsPick(card: WorkCard): boolean {
    if (card.kind !== "linear") return false;
    return !spaceFor(card, panes());
  }

  render(): Element {
    const t = colors();
    if (this.menu) {
      return renderMenu(t, this.menu, {
        busy: this.busy,
        picking: this.picking,
        setPicking: (mode, cx) => {
          this.picking = mode;
          cx.notify();
        },
        needsPick: (card) => this.needsPick(card),
        act: (id, cx, work) => this.act(id, cx, work),
        enter: (card, repo, agent, focus) => this.enter(card, repo, agent, focus),
      });
    }
    if (this.feed) return div();
    return renderPanel(t, {
      tab: this.tab,
      open: this.open,
      setTab: (next, cx) => {
        this.tab = next;
        localStorage.setItem("tab", next);
        cx.notify();
      },
    });
  }
}
