import { View, div, image, svg, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, knownAgents, openOverlay, props, run, spaces, type Program } from "herdr";
import { chromeIcon, colors } from "../../shared/ui.ts";

type InstalledAgent = Program & { run: string[]; installed: boolean };

interface RepoAgentProps {
  space?: string;
  folder?: string;
  repo?: string;
  from?: Record<string, unknown> | null;
  overlay?: string;
}

export default class RepoAgentMenu extends View {
  private agents: InstalledAgent[] = [];
  private loading = true;
  private error: string | null = null;
  private target: RepoAgentProps = {};

  init(_props: unknown, cx: Context): void {
    this.agents = [];
    this.loading = true;
    const context = (props() ?? {}) as RepoAgentProps;
    const target = spaces().find((s) => (context.space ? s.id === context.space : s.active));
    this.target = { space: target?.id, folder: target?.folder, repo: target?.name, ...context };
    cx.spawn(async (cx) => {
      try {
        if (!target) throw new Error("Workspace is no longer available");
        this.agents = (await knownAgents({ on: target.machine })).filter((a) => a.installed);
      } catch (error) {
        this.error = String((error as { message?: unknown })?.message ?? error);
      }
      this.loading = false;
      cx.notify();
    });
  }

  private start(agent: InstalledAgent | null): void {
    const { space, folder } = this.target;
    const overlay = (props() as RepoAgentProps | null)?.overlay ?? "";
    run("tab.new", { space, folder, ...(agent ? { name: agent.name, argv: agent.run } : {}) });
    closeOverlay(overlay);
  }

  private openFrom(): void {
    const overlay = (props() as RepoAgentProps | null)?.overlay ?? "";
    openOverlay({
      mod: "open-from",
      kind: "popup",
      width: 300,
      height: 380,
      props: this.target.from ?? undefined,
    });
    closeOverlay(overlay);
  }

  render(): Element {
    const t = colors();
    const target = this.target;
    return v_flex()
      .w_full()
      .h(target.from ? 362 : 320)
      .min_h(0)
      .p(6)
      .gap(3)
      .bg(t.popover!)
      .text_size(12)
      .child(div().px(8).pt(5).text_color(t.foreground!).font_semibold().child("New session"))
      .child(
        div()
          .px(8)
          .pb(6)
          .truncate()
          .text_size(11)
          .text_color(t.dim!)
          .tooltip(target.folder || "")
          .child(target.repo || "Repository"),
      )
      .child(
        h_flex()
          .id("start-shell")
          .h(34)
          .flex_none()
          .px(8)
          .gap(9)
          .items_center()
          .rounded(6)
          .text_color(t.foreground!)
          .hover((row) => row.bg(t.hover!))
          .cursor_pointer()
          .on_click(() => this.start(null))
          .child(svg("icons/shell.svg").size(16).text_color(t.muted!))
          .child("Shell"),
      )
      .when(Boolean(target.from), (el) =>
        el.child(
          h_flex()
            .id("start-from")
            .h(34)
            .flex_none()
            .px(8)
            .gap(9)
            .items_center()
            .rounded(6)
            .text_color(t.foreground!)
            .hover((row) => row.bg(t.hover!))
            .cursor_pointer()
            .on_click(() => this.openFrom())
            .child(svg(chromeIcon("git-branch")).size(16).text_color(t.muted!))
            .child("Worktree, branch or PR…"),
        ),
      )
      .child(div().h(1).flex_none().mx(8).my(4).bg(t.border!))
      .child(div().px(8).text_size(11).text_color(t.dim!).child("Agents"))
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .children(
            this.agents.map((agent) =>
              h_flex()
                .id(`start-${agent.key}`)
                .h(34)
                .flex_none()
                .px(8)
                .gap(9)
                .items_center()
                .rounded(6)
                .text_color(t.foreground!)
                .hover((row) => row.bg(t.hover!))
                .cursor_pointer()
                .on_click(() => this.start(agent))
                .child(
                  agent.icon
                    ? (agent.tint ? svg(agent.icon).text_color(t.muted!) : image(agent.icon)).size(
                        16,
                      )
                    : div().size(16).child("›"),
                )
                .child(div().flex_1().child(agent.name)),
            ),
          ),
      )
      .when(this.loading || Boolean(this.error) || !this.agents.length, (el) =>
        el.child(
          div()
            .px(8)
            .py(8)
            .text_color(t.muted!)
            .child(
              this.loading
                ? "Checking installed agents…"
                : this.error || "No installed agents found on this machine.",
            ),
        ),
      );
  }
}
