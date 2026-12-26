// "Open from" for a repo: one of its worktrees (open or closed), branches (local or on
// origin) or open PRs, opened as a worktree with `wt new` and shown in a new space.
// Empty, it offers worktrees, PRs and recent branches; typing ranks every match
// (prefix, then word start, then anywhere, then the letters in order). Up/Down pick,
// Tab completes the field to the picked branch, Enter opens it.

import { View, div, svg, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { props, run, exec, closeOverlay, checking, type ExecResult } from "herdr";
import { score } from "../../shared/score.ts";
import { windowsHere } from "../../shared/windows.ts";
import { handlePickerKey, pickerInput } from "../../shared/picker.ts";
import { chromeIcon, colors } from "../../shared/ui.ts";

const LIMIT = 40;
type EntryKind = "worktree" | "pr" | "branch" | "remote";

// Shown before anything is typed: how many of each.
const FIRST: Record<EntryKind, number> = { worktree: 8, pr: 8, branch: 6, remote: 4 };
const HEADS: Record<EntryKind, string> = {
  worktree: "Worktrees",
  pr: "Pull requests",
  branch: "Recent branches",
  remote: "On origin",
};
const ICONS: Record<EntryKind, string> = {
  worktree: "folder",
  pr: "git-compare",
  branch: "git-branch",
  remote: "git-branch",
};

interface OpenFromProps {
  repo?: string;
  folder?: string;
  machine?: string | null;
  overlay?: string;
}

interface OpenFromItem {
  kind: EntryKind;
  name: string;
  branch: string;
  hint: string;
  path?: string | null;
  number?: number;
}

interface WtRepo {
  defaultBranch?: string | null;
  worktrees?: Array<{
    name: string;
    branch?: string | null;
    open?: boolean;
    path?: string | null;
    wip?: boolean;
  }>;
}

interface GhPr {
  number: number;
  title: string;
  headRefName: string;
  isDraft?: boolean;
}

// How well `item` matches `f` (lower is better), or null.
const rank = (item: OpenFromItem, f: string): number | null =>
  score(
    [item.branch, item.name, item.hint].map((s) => s.toLowerCase()),
    f,
  );

// On Windows itself `wt` is Windows Terminal, which must not be started for this.
const NO_WT = "Windows has no wt to make worktrees with. Open the repository on a WSL machine.";

export default class OpenFrom extends View {
  p: OpenFromProps = {};
  filter = "";
  items: OpenFromItem[] = [];
  loading = true;
  busy: OpenFromItem | null = null;
  error: string | null = null;
  input!: InputState;
  at = 0;

  override init(_props: unknown, cx: Context): void {
    const p = (props() as OpenFromProps | undefined) ?? {};
    this.p = p;
    this.filter = "";
    this.items = [];
    this.loading = true;
    this.busy = null;
    this.error = null;
    this.input = InputState.new({ placeholder: "Worktree, branch or PR…" });
    this.at = 0; // the picked row among shown()
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => {
      const item = this.shown()[this.at];
      if (item) this.open(item, cx);
    });
    if (checking()) return; // `herdr-app check` runs init() for real: start nothing
    this.input.focus();
    cx.timer.after(300, () => this.input.focus());
    cx.spawn(async (cx) => {
      try {
        this.items = await this.load();
      } catch (e) {
        this.error = String(e instanceof Error ? e.message : e);
      }
      this.loading = false;
      cx.notify();
    });
  }

  async sh(cmd: string, args: string[], timeout = 20000): Promise<ExecResult> {
    if (cmd === "wt" && !this.p.machine && windowsHere()) throw new Error(NO_WT);
    return exec(cmd, args, {
      ...(this.p.folder ? { cwd: this.p.folder } : {}),
      ...(this.p.machine ? { on: this.p.machine } : {}),
      timeout,
    });
  }

  // Worktrees first, then PRs, then branches by last commit; each name once, as the
  // kind that says the most about it.
  async load(): Promise<OpenFromItem[]> {
    const [list, local, remote, prs] = await Promise.all([
      this.sh("wt", ["list", "--json"]).catch(() => null),
      this.sh("git", [
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname:short)",
        "refs/heads",
      ]),
      this.sh("git", [
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname:short)",
        "refs/remotes/origin",
      ]),
      this.sh("gh", [
        "pr",
        "list",
        "--limit",
        String(LIMIT),
        "--json",
        "number,title,headRefName,isDraft",
      ]).catch(() => null),
    ]);
    const items: OpenFromItem[] = [];
    const taken = new Set<string>();
    let main: string | null = null;
    if (list?.code === 0) {
      const repo = (JSON.parse(list.stdout) as { repos?: WtRepo[] }).repos?.[0];
      main = repo?.defaultBranch ?? null;
      for (const w of repo?.worktrees ?? []) {
        if (!w.branch) continue;
        taken.add(w.branch);
        items.push({
          kind: "worktree",
          name: w.name,
          branch: w.branch,
          path: w.open ? (w.path ?? null) : null,
          hint: w.open ? "open" : w.wip ? "closed · wip" : "closed",
        });
      }
    }
    if (prs?.code === 0)
      for (const pr of JSON.parse(prs.stdout || "[]") as GhPr[]) {
        if (taken.has(pr.headRefName)) continue;
        taken.add(pr.headRefName);
        items.push({
          kind: "pr",
          name: pr.title,
          branch: pr.headRefName,
          number: pr.number,
          hint: `#${pr.number}${pr.isDraft ? " draft" : ""}`,
        });
      }
    const locals = local.code === 0 ? local.stdout.split("\n").filter(Boolean) : [];
    const localSet = new Set(locals);
    for (const b of locals) {
      if (taken.has(b) || b === main) continue;
      taken.add(b);
      items.push({ kind: "branch", name: b, branch: b, hint: "local" });
    }
    if (remote.code === 0)
      for (const ref of remote.stdout.split("\n").filter(Boolean)) {
        const b = ref.replace(/^origin\//, "");
        if (b === "HEAD" || ref === "origin" || taken.has(b) || b === main || localSet.has(b))
          continue;
        taken.add(b);
        items.push({ kind: "remote", name: b, branch: b, hint: "origin" });
        if (items.length > LIMIT * 4) break;
      }
    return items;
  }

  shown(): OpenFromItem[] {
    const f = this.filter.trim().toLowerCase();
    if (!f) {
      const seen: Partial<Record<EntryKind, number>> = {};
      return this.items.filter((i) => {
        const count = (seen[i.kind] ?? 0) + 1;
        seen[i.kind] = count;
        return count <= FIRST[i.kind];
      });
    }
    return this.items
      .map((item, i) => ({ item, i, s: rank(item, f) }))
      .filter((m): m is { item: OpenFromItem; i: number; s: number } => m.s !== null)
      .sort((x, y) => x.s - y.s || x.i - y.i)
      .slice(0, LIMIT)
      .map((m) => m.item);
  }

  // The picked branch completes what is typed (Tab); null when it wouldn't add anything.
  completion(): string | null {
    const item = this.shown()[this.at];
    return item && item.branch !== this.filter ? item.branch : null;
  }

  // The worktree's folder, made or reopened by wt; a PR's head is fetched into a local
  // branch first (forks too), a branch only on origin starts from origin's copy.
  async folderFor(item: OpenFromItem): Promise<string> {
    if (item.path) return item.path;
    const ok = (r: ExecResult, what: string): ExecResult => {
      if (r.code !== 0)
        throw new Error((r.stderr || r.stdout || `${what} failed`).trim().split("\n").pop());
      return r;
    };
    const has = async (b: string): Promise<boolean> =>
      (await this.sh("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${b}`])).code === 0;
    let args = [item.branch];
    if (item.kind === "pr" && !(await has(item.branch)))
      ok(
        await this.sh(
          "git",
          ["fetch", "--quiet", "origin", `pull/${item.number}/head:${item.branch}`],
          60000,
        ),
        "git fetch",
      );
    if (item.kind === "remote" && !(await has(item.branch))) {
      ok(await this.sh("git", ["fetch", "--quiet", "origin", item.branch], 60000), "git fetch");
      args = [item.branch, `origin/${item.branch}`];
    }
    const r = ok(await this.sh("wt", ["new", ...args], 120000), "wt new");
    return r.stdout.trim().split("\n").pop() ?? "";
  }

  open(item: OpenFromItem, cx: Context): void {
    if (this.busy) return;
    this.busy = item;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const folder = await this.folderFor(item);
        run("space.new", { machine: this.p.machine ?? "", folder });
        if (this.p.overlay) closeOverlay(this.p.overlay);
      } catch (e) {
        this.error = String(e instanceof Error ? e.message : e);
        this.busy = null;
        cx.notify();
      }
    });
  }

  override render(): Element {
    const t = colors();
    const rows = this.shown();
    const typed = Boolean(this.filter.trim());
    const complete = this.completion();
    const list: Element[] = [];
    rows.forEach((item, i) => {
      if (!typed && item.kind !== rows[i - 1]?.kind)
        list.push(
          div()
            .px(6)
            .pt(i ? 8 : 2)
            .pb(2)
            .text_size(10.5)
            .font_semibold()
            .text_color(t.dim!)
            .child(HEADS[item.kind]),
        );
      list.push(
        h_flex()
          .id(`open-from-${i}`)
          .h(28)
          .flex_none()
          .px(6)
          .gap(8)
          .items_center()
          .rounded(5)
          .when(i === this.at, (el) => el.bg(t.hover!))
          .cursor_pointer()
          .hover((el) => el.bg(t.hover!))
          .tooltip(item.branch)
          .on_click((_e, cx) => this.open(item, cx))
          .child(
            svg(chromeIcon(ICONS[item.kind]))
              .size(12)
              .flex_none()
              .text_color(item.kind === "remote" ? t.dim! : t.muted!),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_color(item.kind === "remote" ? t.muted! : t.foreground!)
              .child(this.busy === item ? `${item.name}\u2026` : item.name),
          )
          .child(div().flex_none().text_size(10.5).text_color(t.dim!).child(item.hint)),
      );
    });
    return v_flex()
      .id("open-from")
      .w_full()
      .h(380)
      .p(6)
      .gap(4)
      .bg(t.popover!)
      .text_size(12)
      .on_key_down((e, cx) => handlePickerKey(e, cx, this, rows, complete))
      .child(
        div()
          .px(6)
          .pt(2)
          .text_size(10.5)
          .text_color(t.dim!)
          .child(`Open in ${this.p.repo ?? "this repo"} as a worktree`),
      )
      .child(pickerInput(t, this.input, { typed, complete, maxHintWidth: 140 }))
      .child(
        v_flex()
          .id("open-from-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .children(list)
          .when(this.loading, (el) =>
            el.child(
              div()
                .px(6)
                .py(6)
                .text_color(t.dim!)
                .child("Loading worktrees, branches and PRs\u2026"),
            ),
          )
          .when(!this.loading && !rows.length, (el) =>
            el.child(
              div()
                .px(6)
                .py(6)
                .text_color(t.dim!)
                .child(typed ? "Nothing matches." : "No worktrees, PRs or branches."),
            ),
          ),
      )
      .when(Boolean(this.error), (el) =>
        el.child(div().px(6).py(4).text_size(11).text_color(t.blocked!).child(this.error!)),
      );
  }
}
