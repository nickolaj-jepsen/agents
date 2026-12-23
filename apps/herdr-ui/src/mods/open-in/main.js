// "Open in" for a checkout card: its PR or branch on GitHub, Sublime Merge, Proofread, Zed, a new
// shell tab there, or its path. Remote checkouts open in Proofread and Zed over ssh; Sublime Merge
// only reaches this computer's. On Windows VS Code and Explorer take their place: both reach a WSL
// distribution, and VS Code an ssh host too.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, props, run, exec, closeOverlay, settings } from "herdr";
import { baseOf, codeUrl, explorerPath } from "../../shared/platform.js";
import { explore, macosWindow, openUrl, windowsWindow } from "../../shared/windows.js";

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

export default class OpenIn extends View {
  init() {
    this.error = null;
    this.busy = null;
  }

  // Waits for the program's launcher to hand off, then closes; its errors stay here.
  launch(id, cx, work) {
    if (this.busy) return;
    this.busy = id;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await work(cx);
        closeOverlay(props()?.overlay);
      } catch (e) {
        this.error = String(e.message ?? e);
        this.busy = null;
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const local = !p.machine;
    const ok = (r, what) => {
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || `${what} failed`).trim());
      return r;
    };
    // The distribution the folder is in: the machine's, or the one Herdr runs "this computer" in.
    const distro = (local ? settings()?.wsl : p.distro) || undefined;
    const windowsApps = [
      {
        id: "code",
        icon: "square-pen",
        label: "VS Code",
        hint: distro ? "in WSL" : local ? "" : "over ssh",
        enabled: true,
        go: (cx) =>
          this.launch("code", cx, async () => {
            const host = local || distro ? undefined : p.host;
            ok(await openUrl(codeUrl({ path: p.folder, distro, host, folder: true })), "VS Code");
          }),
      },
      {
        id: "explorer",
        icon: "folder",
        label: "Explorer",
        hint: local || distro ? "" : "this computer only",
        enabled: Boolean(local || distro),
        go: (cx) => this.launch("explorer", cx, () => explore(explorerPath(p.folder, distro))),
      },
    ];
    // Zed and Proofread both take a folder on another machine as an ssh address.
    const folderUrl = local ? p.folder : `ssh://${p.host}${p.folder}`;
    const linuxApps = [
      {
        id: "smerge",
        icon: "git-branch",
        label: "Sublime Merge",
        hint: local ? "" : "this computer only",
        enabled: local,
        go: (cx) =>
          this.launch("smerge", cx, async () =>
            ok(await exec("smerge", [p.folder], { timeout: 15000 }), "smerge"),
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
    const macosApps = [
      {
        id: "smerge",
        icon: "git-branch",
        label: "Sublime Merge",
        hint: local ? "" : "this computer only",
        enabled: local,
        go: (cx) =>
          this.launch("smerge", cx, async () =>
            ok(await exec("sh", ["-c", MAC_SMERGE, "sh", p.folder], { timeout: 15000 }), "smerge"),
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
            const args = local ? [p.folder] : ["--remote", `ssh-remote+${p.host}`, p.folder];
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
            ok(await exec("open", [p.folder], { timeout: 15000 }), "Finder"),
          ),
      },
    ];
    const items = [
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
                await exec("gh", ["browse", "--no-browser", "--branch", p.branch], {
                  cwd: p.folder,
                  on: p.machine,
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
          run("tab.new", { space: p.space, folder: p.folder });
          closeOverlay(p.overlay);
        },
      },
      {
        id: "copy",
        icon: "files",
        label: "Copy path",
        hint: "",
        enabled: true,
        go: (cx) => {
          cx.write_to_clipboard(p.folder);
          closeOverlay(p.overlay);
        },
      },
    ];
    return v_flex()
      .w_full()
      .p(4)
      .gap(1)
      .bg(t.popover)
      .text_size(12)
      .child(
        div()
          .px(8)
          .pt(4)
          .pb(3)
          .truncate()
          .text_size(10.5)
          .text_color(t.dim)
          .tooltip(p.folder ?? "")
          .child(`Open ${p.branch ?? baseOf(p.folder)} in`),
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
            .text_color(item.enabled ? t.foreground : t.dim)
            .when(item.enabled, (el) =>
              el
                .cursor_pointer()
                .hover((row) => row.bg(t.hover))
                .on_click((_e, cx) => item.go(cx)),
            )
            .child(
              svg(`mods/workspace-chrome/${item.icon}.svg`)
                .size(13)
                .flex_none()
                .text_color(t.muted),
            )
            .child(
              div()
                .flex_1()
                .child(this.busy === item.id ? `${item.label}…` : item.label),
            )
            .child(div().text_size(10.5).text_color(t.dim).child(item.hint)),
        ),
      )
      .when(Boolean(this.error), (el) =>
        el.child(div().px(8).py(4).text_size(11).text_color(t.blocked).child(this.error)),
      );
  }
}
