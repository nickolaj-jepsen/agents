// New space: pick a host, then a folder there. Offered: home, the repos last open
// (newest first, as the sidebar recorded them), then ~/nixos, ~/dev/* and
// ~/dev/devenv-tilt/projects/*; anything open now is left out. Typing ranks the
// matches (prefix, word start, anywhere, letters in order) and a typed ~/ or / path
// can be opened as is. Up/Down pick, Tab completes the field, Enter opens.

import { View, div, svg, type AsyncContext, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { props, run, exec, hc, home, closeOverlay, spaces, panes, checking } from "herdr";
import { ago } from "../../shared/ago.ts";
import { score } from "../../shared/score.ts";
import { handlePickerKey, pickerInput } from "../../shared/picker.ts";
import { checkoutWords } from "../../shared/machine.ts";
import { loadMachine } from "../../shared/machine-load.ts";
import { readShared } from "../../shared/bus.ts";
import { chromeIcon, colors } from "../../shared/ui.ts";
import {
  addDistro,
  baseOf,
  dirOf,
  isWindowsPath,
  newDistros,
  tilde,
  within,
  type MachineLike,
} from "../../shared/platform.ts";
import { powershell, windowsHere } from "../../shared/windows.ts";

const LIMIT = 40;
// How long a machine just added may take to connect: a distribution that was off starts first.
const CONNECT = 30000;
// Folders worth offering on every host: its home, then the machine's `checkouts`, which are
// globs under each host's home (`shared/machine.ts`). A last glob that matches nothing is no failure.
const listing = (checkouts: readonly string[]): string => `printf '%s\\n' "$HOME"
for d in ${checkoutWords(checkouts)}; do
  [ -d "$d" ] && printf '%s\\n' "\${d%/}"
done
exit 0`;
// The same on Windows itself, which has no sh. The globs have passed `checkoutGlob`.
const windowsListing = (
  checkouts: readonly string[],
): string => `$h = [Environment]::GetFolderPath('UserProfile'); $h
foreach ($g in ${checkouts.map((glob) => `'${glob}'`).join(", ")}) {
  Get-Item -Path (Join-Path $h $g) -ErrorAction SilentlyContinue | Where-Object PSIsContainer | ForEach-Object FullName
}`;

type ItemKind = "home" | "recent" | "dir" | "path";

interface SpaceItem {
  kind: ItemKind;
  name: string;
  folder: string;
  hint: string;
}

interface HostListing {
  home: string | null;
  dirs: string[];
  loading: boolean;
}

interface NewSpaceProps {
  machines?: string[];
  overlay?: string;
}

interface MachineEntry extends MachineLike {
  state?: string;
}

const HEADS: Record<ItemKind, string> = {
  home: "",
  recent: "Recent",
  dir: "Projects",
  path: "",
};

const ICONS: Record<ItemKind, string> = {
  home: "monitor",
  recent: "clock",
  dir: "folder",
  path: "folder-plus",
};

// How well `item` matches `f` (lower is better), or null: the name leads, the folder only counts after.
const rank = (item: SpaceItem, f: string): number | null =>
  score([item.name.toLowerCase(), item.folder.toLowerCase()], f, 1);

export default class NewSpace extends View {
  p: NewSpaceProps = {};
  host: string | null = null;
  filter = "";
  at = 0;
  busy = false;
  listed: Record<string, HostListing> = {};
  hosts: string[] = [];
  machines: MachineEntry[] = [];
  distros: string[] = [];
  adding: string | null = null;
  error: string | null = null;
  input!: InputState;

  override init(_props: unknown, cx: Context): void {
    this.p = (props() as NewSpaceProps | undefined) ?? {};
    this.host = null; // null: this computer
    this.filter = "";
    this.at = 0;
    this.busy = false;
    this.listed = {}; // host -> { home, dirs } once asked
    this.hosts = [...(this.p.machines ?? [])];
    this.machines = [];
    this.distros = []; // WSL distributions that are no machine yet
    this.adding = null;
    this.error = null;
    this.input = InputState.new({ placeholder: "Folder or repo…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", () => {
      const item = this.shown()[this.at];
      if (item) this.open(item);
    });
    if (checking()) return; // `herdr-app check` runs init() for real: start nothing
    this.input.focus();
    cx.timer.after(300, () => this.input.focus());
    this.list(null, cx);
    if (windowsHere()) this.findDistros(cx);
  }

  findDistros(cx: Context): void {
    cx.spawn(async (cx) => {
      try {
        const [listed, ls] = await Promise.all([
          exec("wsl.exe", ["--list", "--quiet"], { timeout: 10000 }),
          hc(["machine", "ls", "--json"]),
        ]);
        this.machines = (JSON.parse(ls.stdout) as { machines?: MachineEntry[] }).machines ?? [];
        if (listed.code === 0) this.distros = newDistros(listed.stdout, this.machines);
      } catch {
        // No WSL here: nothing to offer.
        this.distros = [];
      }
      cx.notify();
    });
  }

  // Makes a distribution a machine, and picks it.
  addDistro(distro: string, cx: Context): void {
    if (this.adding) return;
    this.adding = distro;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await hc(addDistro(distro, this.machines));
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "hc machine add failed");
        const { name } = JSON.parse(r.stdout) as { name: string };
        await this.connected(name, cx);
        this.distros = this.distros.filter((d) => d !== distro);
        this.hosts.push(name);
        this.pick(name, cx);
      } catch (e) {
        this.error = `${distro}: ${e instanceof Error ? e.message : String(e)}`;
      }
      this.adding = null;
      cx.notify();
    });
  }

  // Waits until a machine just added takes commands: its folders are listed once, when picked.
  async connected(name: string, cx: AsyncContext): Promise<void> {
    const until = Date.now() + CONNECT;
    while (Date.now() < until) {
      const r = await hc(["machine", "ls", "--json"]);
      const machines = (JSON.parse(r.stdout) as { machines?: MachineEntry[] }).machines ?? [];
      const m = machines.find((entry) => entry.name === name);
      if (m?.state === "connected") return;
      await cx.sleep(250);
    }
    throw new Error("added, but it hasn't connected yet");
  }

  pick(host: string | null, cx: Context | AsyncContext): void {
    this.host = host;
    this.at = 0;
    this.list(host, cx);
    this.input.focus();
    cx.notify();
  }

  list(host: string | null, cx: Context | AsyncContext): void {
    const key = host ?? "";
    if (this.listed[key]) return;
    const entry: HostListing = { home: host ? null : home(), dirs: [], loading: true };
    this.listed[key] = entry;
    cx.spawn(async (cx) => {
      try {
        const { checkouts } = await loadMachine();
        const r =
          !host && windowsHere()
            ? await powershell(windowsListing(checkouts), { timeout: 10000 })
            : await exec("sh", ["-c", listing(checkouts)], {
                ...(host ? { on: host } : {}),
                timeout: 10000,
              });
        if (r.code === 0) {
          const [h, ...dirs] = r.stdout.split(/\r?\n/).filter(Boolean);
          entry.home = h ?? entry.home;
          entry.dirs = dirs;
        }
      } catch {
        // The machine is away: fall back to home and recent entries only.
        entry.dirs = [];
      }
      entry.loading = false;
      cx.notify();
    });
  }

  // Folders open on the host now: its spaces' terminals' folders.
  openFolders(): string[] {
    const tabs = new Set(
      spaces()
        .filter((s) => (s.machine ?? null) === this.host)
        .flatMap((s) => s.tabs.map((tab) => tab.id)),
    );
    return panes()
      .filter((p): p is typeof p & { cwd: string } => tabs.has(p.tab) && Boolean(p.cwd))
      .map((p) => p.cwd);
  }

  items(): SpaceItem[] {
    const entry = this.listed[this.host ?? ""] ?? { home: null, dirs: [], loading: false };
    const homeDir = entry.home ?? (this.host ? null : home());
    const open = this.openFolders();
    const recent = (readShared("repos.recent") ?? []).filter(
      (r) => (r.machine ?? null) === this.host,
    );
    const isOpen = (folder: string): boolean =>
      recent.some((r) => r.folder === folder && r.open) || open.some((cwd) => within(cwd, folder));
    const items: SpaceItem[] = [];
    const taken = new Set<string>();
    items.push({ kind: "home", name: "~", folder: homeDir ?? "", hint: "home" });
    const now = Date.now();
    for (const r of [...recent].sort((a, b) => b.at - a.at)) {
      if (taken.has(r.folder) || isOpen(r.folder) || r.folder === homeDir) continue;
      taken.add(r.folder);
      items.push({
        kind: "recent",
        name: baseOf(r.folder),
        folder: r.folder,
        hint: ago(now - r.at),
      });
    }
    for (const d of entry.dirs) {
      if (taken.has(d) || isOpen(d)) continue;
      taken.add(d);
      items.push({
        kind: "dir",
        name: baseOf(d),
        folder: d,
        hint: tilde(dirOf(d), homeDir),
      });
    }
    return items;
  }

  shown(): SpaceItem[] {
    const f = this.filter.trim().toLowerCase();
    const items = this.items();
    if (!f) return items.slice(0, LIMIT);
    const matches = items
      .map((item, i) => ({ item, i, s: rank(item, f) }))
      .filter((m): m is { item: SpaceItem; i: number; s: number } => m.s !== null)
      .sort((x, y) => x.s - y.s || x.i - y.i)
      .slice(0, LIMIT)
      .map((m) => m.item);
    // A typed path opens as is.
    const typed = this.filter.trim();
    if (/^[~/]/.test(typed) || (!this.host && windowsHere() && isWindowsPath(typed))) {
      const homeDir = this.listed[this.host ?? ""]?.home ?? (this.host ? null : home());
      const folder = typed.startsWith("~") && homeDir ? homeDir + typed.slice(1) : typed;
      matches.unshift({ kind: "path", name: typed, folder, hint: "open this folder" });
    }
    return matches;
  }

  completion(): string | null {
    const item = this.shown()[this.at];
    return item && item.kind !== "path" && item.name !== this.filter ? item.name : null;
  }

  open(item: SpaceItem): void {
    if (this.busy) return;
    this.busy = true;
    run("space.new", {
      machine: this.host ?? "",
      ...(item.folder ? { folder: item.folder } : {}),
    });
    if (this.p.overlay) closeOverlay(this.p.overlay);
  }

  override render(): Element {
    const t = colors();
    const rows = this.shown();
    const typed = Boolean(this.filter.trim());
    const complete = this.completion();
    const hosts: (string | null)[] = [null, ...this.hosts];
    const loading = this.listed[this.host ?? ""]?.loading;
    const list: Element[] = [];
    rows.forEach((item, i) => {
      if (!typed && HEADS[item.kind] && item.kind !== rows[i - 1]?.kind)
        list.push(
          div()
            .px(6)
            .pt(8)
            .pb(2)
            .text_size(10.5)
            .font_semibold()
            .text_color(t.dim!)
            .child(HEADS[item.kind]),
        );
      list.push(
        h_flex()
          .id(`new-space-${i}`)
          .h(28)
          .flex_none()
          .px(6)
          .gap(8)
          .items_center()
          .rounded(5)
          .when(i === this.at, (el) => el.bg(t.hover!))
          .cursor_pointer()
          .hover((el) => el.bg(t.hover!))
          .tooltip(item.folder || "Home")
          .on_click(() => this.open(item))
          .child(svg(chromeIcon(ICONS[item.kind])).size(12).flex_none().text_color(t.muted!))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground!).child(item.name))
          .child(
            div()
              .flex_none()
              .max_w(140)
              .truncate()
              .text_size(10.5)
              .text_color(t.dim!)
              .child(item.hint),
          ),
      );
    });
    return v_flex()
      .id("new-space")
      .w_full()
      .h(420)
      .p(6)
      .gap(6)
      .bg(t.popover!)
      .text_size(12)
      .on_key_down((e, cx) => handlePickerKey(e, cx, this, rows, complete))
      .child(
        h_flex()
          .flex_none()
          .flex_wrap()
          .gap(4)
          .children(
            hosts.map((h) =>
              h_flex()
                .id(`new-space-host-${h ?? "local"}`)
                .h(24)
                .px(8)
                .gap(5)
                .items_center()
                .rounded(5)
                .text_size(11.5)
                .cursor_pointer()
                .when(h === this.host, (el) => el.bg(t.selected!).text_color(t.foreground!))
                .when(h !== this.host, (el) =>
                  el.text_color(t.dim!).hover((s) => s.bg(t.hover!).text_color(t.muted!)),
                )
                .on_click((_e, cx) => this.pick(h, cx))
                .child(svg(chromeIcon(h ? "server" : "monitor")).size(11))
                .child(h ?? "This computer"),
            ),
          )
          .children(
            this.distros.map((d) =>
              h_flex()
                .id(`new-space-distro-${d}`)
                .h(24)
                .px(8)
                .gap(5)
                .items_center()
                .rounded(5)
                .text_size(11.5)
                .text_color(t.dim!)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover!).text_color(t.muted!))
                .tooltip(`Add the WSL distribution ${d} as a machine`)
                .on_click((_e, cx) => this.addDistro(d, cx))
                .child(svg(chromeIcon("plus")).size(11))
                .child(this.adding === d ? `${d}…` : `${d} (WSL)`),
            ),
          ),
      )
      .when(Boolean(this.error), (el) =>
        el.child(
          div()
            .id("new-space-error")
            .px(6)
            .text_size(11)
            .truncate()
            .tooltip(this.error!)
            .text_color(t.blocked!)
            .child(this.error!),
        ),
      )
      .child(pickerInput(t, this.input, { typed, complete, maxHintWidth: 120 }))
      .child(
        v_flex()
          .id("new-space-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .children(list)
          .when(Boolean(loading), (el) =>
            el.child(div().px(6).py(6).text_color(t.dim!).child("Looking for projects…")),
          )
          .when(typed && !rows.length, (el) =>
            el.child(div().px(6).py(6).text_color(t.dim!).child("Nothing matches.")),
          ),
      )
      .child(
        h_flex()
          .id("new-space-add-machine")
          .h(26)
          .flex_none()
          .px(6)
          .gap(8)
          .items_center()
          .rounded(5)
          .text_size(11.5)
          .text_color(t.dim!)
          .cursor_pointer()
          .hover((el) => el.bg(t.hover!).text_color(t.muted!))
          .on_click(() => {
            run("mod.open", { name: "machine-add" });
            if (this.p.overlay) closeOverlay(this.p.overlay);
          })
          .child(svg(chromeIcon("plus")).size(12))
          .child("Add machine…"),
      );
  }
}
