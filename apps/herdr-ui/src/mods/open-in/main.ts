// "Open in" for a checkout card: its PR or branch on GitHub, Sublime Merge, Proofread, Zed, a new
// shell tab there, or its path. Remote checkouts open in Proofread and Zed over ssh; Sublime Merge
// only reaches this computer's. On Windows VS Code and Explorer take their place: both reach a WSL
// distribution, and VS Code an ssh host too.

import { View, div, svg, type AsyncContext, type Context, type Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, run, exec, closeOverlay, settings, type ExecResult } from "herdr";
import { baseOf, codeUrl, explorerPath } from "../../shared/platform.ts";
import { explore, macosWindow, openUrl, windowsWindow } from "../../shared/windows.ts";
import { chromeIcon, colors } from "../../shared/ui.ts";

// Proofread has no launcher that hands off: its command is the window, and runs until that closes.
// So it starts in a session of its own, once the shell has seen that it is installed.
const PROOFREAD = `command -v proofread >/dev/null || { echo "proofread is not installed" >&2; exit 127; }
setsid -f proofread "$1" </dev/null >/dev/null 2>&1`;

const MAC_SMERGE = `if command -v smerge >/dev/null; then exec smerge "$1"
elif [ -x "/Applications/Sublime Merge.app/Contents/SharedSupport/bin/smerge" ]; then exec "/Applications/Sublime Merge.app/Contents/SharedSupport/bin/smerge" "$1"
else exec open -a "Sublime Merge" "$1"
fi`;

const MAC_ZED = `if command -v zed >/dev/null; then exec zed "$1"
elif [ -x "/Applications/Zed.app/Contents/MacOS/cli" ]; then exec "/Applications/Zed.app/Contents/MacOS/cli" "$1"
else echo "zed is not installed" >&2; exit 127
fi`;

const MAC_CODE = `if command -v code >/dev/null; then exec code "$@"
elif [ -x "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" ]; then exec "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" "$@"
else echo "code is not installed" >&2; exit 127
fi`;

interface OpenInProps {
  machine?: string | null;
  host?: string | null;
  distro?: string | null;
  folder?: string;
  branch?: string | null;
  space?: string;
  overlay?: string;
  pr?: { number: number; url: string } | null;
}

interface MenuItem {
  id: string;
  icon: string;
  label: string;
  hint: string;
  enabled: boolean;
  go: (cx: Context) => void;
}

export default class OpenIn extends View {
  error: string | null = null;
  busy: string | null = null;

  override init(): void {
    this.error = null;
    this.busy = null;
  }

  // Waits for the program's launcher to hand off, then closes; its errors stay here.
  launch(id: string, cx: Context, work: (cx: AsyncContext) => Promise<unknown>): void {
    if (this.busy) return;
    this.busy = id;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await work(cx);
        const overlay = (props() as OpenInProps | undefined)?.overlay;
        if (overlay) closeOverlay(overlay);
      } catch (e) {
        this.error = String(e instanceof Error ? e.message : e);
        this.busy = null;
        cx.notify();
      }
    });
  }

  override render(): Element {
    const t = colors();
    const p = (props() as OpenInProps | undefined) ?? {};
    const folder = p.folder ?? "";
    const local = !p.machine;
    const ok = (r: ExecResult, what: string): ExecResult => {
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || `${what} failed`).trim());
      return r;
    };
    // The distribution the folder is in: the machine's, or the one Herdr runs "this computer" in.
    const distro = (local ? (settings().wsl as string | undefined) : p.distro) || undefined;
    const windowsApps: MenuItem[] = [
      {
        id: "code",
        icon: "square-pen",
        label: "VS Code",
        hint: distro ? "in WSL" : local ? "" : "over ssh",
        enabled: true,
        go: (cx) =>
          this.launch("code", cx, async () => {
            const host = local || distro ? undefined : (p.host ?? undefined);
            ok(await openUrl(codeUrl({ path: folder, distro, host, folder: true })), "VS Code");
          }),
      },
      {
        id: "explorer",
        icon: "folder",
        label: "Explorer",
        hint: local || distro ? "" : "this computer only",
        enabled: Boolean(local || distro),
        go: (cx) => this.launch("explorer", cx, () => explore(explorerPath(folder, distro))),
      },
    ];
    // Zed and Proofread both take a folder on another machine as an ssh address.
    const folderUrl = local ? folder : `ssh://${p.host}${folder}`;
    const linuxApps: MenuItem[] = [
      {
        id: "smerge",
        icon: "git-branch",
        label: "Sublime Merge",
        hint: local ? "" : "this computer only",
        enabled: local,
        go: (cx) =>
          this.launch("smerge", cx, async () =>
            ok(await exec("smerge", [folder], { timeout: 15000 }), "smerge"),
          ),
      },
      {
        id: "proofread",
        icon: "file-text",
        label: "Proofread",
        hint: local ? "" : "over ssh",
        enabled: true,
        go: (cx) =>
          this.launch("proofread", cx, async () =>
            ok(
              await exec("sh", ["-c", PROOFREAD, "sh", folderUrl], { timeout: 15000 }),
              "proofread",
            ),
          ),
      },
      {
        id: "zed",
        icon: "square-pen",
        label: "Zed",
        hint: local ? "" : "over ssh",
        enabled: true,
        go: (cx) =>
          this.launch("zed", cx, async () =>
            ok(await exec("zeditor", [folderUrl], { timeout: 15000 }), "zeditor"),
          ),
      },
    ];
    const macosApps: MenuItem[] = [
      {
        id: "smerge",
        icon: "git-branch",
        label: "Sublime Merge",
        hint: local ? "" : "this computer only",
        enabled: local,
        go: (cx) =>
          this.launch("smerge", cx, async () =>
            ok(await exec("sh", ["-c", MAC_SMERGE, "sh", folder], { timeout: 15000 }), "smerge"),
          ),
      },
      {
        id: "zed",
        icon: "square-pen",
        label: "Zed",
        hint: local ? "" : "over ssh",
        enabled: true,
        go: (cx) =>
          this.launch("zed", cx, async () =>
            ok(await exec("sh", ["-c", MAC_ZED, "sh", folderUrl], { timeout: 15000 }), "zed"),
          ),
      },
      {
        id: "code",
        icon: "square-pen",
        label: "VS Code",
        hint: local ? "" : "over ssh",
        enabled: true,
        go: (cx) =>
          this.launch("code", cx, async () => {
            const args = local ? [folder] : ["--remote", `ssh-remote+${p.host}`, folder];
            ok(await exec("sh", ["-c", MAC_CODE, "sh", ...args], { timeout: 15000 }), "code");
          }),
      },
      {
        id: "finder",
        icon: "folder",
        label: "Finder",
        hint: local ? "" : "this computer only",
        enabled: local,
        go: (cx) =>
          this.launch("finder", cx, async () =>
            ok(await exec("open", [folder], { timeout: 15000 }), "Finder"),
          ),
      },
    ];
    const items: MenuItem[] = [
      {
        id: "github",
        icon: "git-compare",
        label: "GitHub",
        hint: p.pr ? `PR #${p.pr.number}` : p.branch ? "branch" : "",
        enabled: Boolean(p.pr || p.branch),
        go: (cx) =>
          this.launch("github", cx, async (cx) => {
            let url = p.pr?.url;
            if (!url) {
              const r = ok(
                await exec("gh", ["browse", "--no-browser", "--branch", p.branch ?? ""], {
                  cwd: folder,
                  ...(p.machine ? { on: p.machine } : {}),
                  timeout: 15000,
                }),
                "gh browse",
              );
              url = r.stdout.trim();
            }
            cx.open_url(url);
          }),
      },
      ...(windowsWindow() ? windowsApps : macosWindow() ? macosApps : linuxApps),
      {
        id: "shell",
        icon: "terminal",
        label: "Shell",
        hint: "new tab",
        enabled: true,
        go: () => {
          run("tab.new", { space: p.space, folder });
          if (p.overlay) closeOverlay(p.overlay);
        },
      },
      {
        id: "copy",
        icon: "files",
        label: "Copy path",
        hint: "",
        enabled: true,
        go: (cx) => {
          cx.write_to_clipboard(folder);
          if (p.overlay) closeOverlay(p.overlay);
        },
      },
    ];
    return v_flex()
      .w_full()
      .p(4)
      .gap(1)
      .bg(t.popover!)
      .text_size(12)
      .child(
        div()
          .px(8)
          .pt(4)
          .pb(3)
          .truncate()
          .text_size(10.5)
          .text_color(t.dim!)
          .tooltip(folder)
          .child(`Open ${p.branch ?? baseOf(folder)} in`),
      )
      .children(
        items.map((item) =>
          h_flex()
            .id(`open-${item.id}`)
            .h(28)
            .flex_none()
            .px(8)
            .gap(9)
            .items_center()
            .rounded(5)
            .text_color(item.enabled ? t.foreground! : t.dim!)
            .when(item.enabled, (el) =>
              el
                .cursor_pointer()
                .hover((row) => row.bg(t.hover!))
                .on_click((_e, cx) => item.go(cx)),
            )
            .child(svg(chromeIcon(item.icon)).size(13).flex_none().text_color(t.muted!))
            .child(
              div()
                .flex_1()
                .child(this.busy === item.id ? `${item.label}…` : item.label),
            )
            .child(div().text_size(10.5).text_color(t.dim!).child(item.hint)),
        ),
      )
      .when(Boolean(this.error), (el) =>
        el.child(div().px(8).py(4).text_size(11).text_color(t.blocked!).child(this.error!)),
      );
  }
}
