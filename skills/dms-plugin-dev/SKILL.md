---
name: dms-plugin-dev
description: "Run and drive a DankMaterialShell (DMS) plugin in an isolated headless sway, with no effect on the live desktop. Use when developing, fixing or reviewing a DMS bar plugin or its QML, or to see how one renders or responds."
compatibility: Requires nix, plus dms on PATH.
metadata:
  version: 0.1.2
  summary: "Runs and drives a DankMaterialShell plugin in a headless sway, off your live desktop."
  category: harnesses
---

A DMS plugin's QML is only checked by loading it, and `qmllint` can't resolve DMS's types, so a lint proves little. Load it in real DMS and look.

`scripts/sandbox.sh` starts one. It has its own `HOME`, runtime dir and no session bus, so its keys can't reach your windows, and a daemon started in it can't reach your live one. It copies your bar layout and colours, and takes the plugin from the working tree.

## Tools

| Command                                                     | Does                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------- |
| `sandbox.sh up --plugin <dir>=<id> [--size WxH]`            | Fresh sandbox, replacing the last; waits for the plugin to load     |
| `sandbox.sh bg <name> <cmd...>` / `sandbox.sh run <cmd...>` | A long-lived process, logged to `<name>.log` / a command, inside    |
| `sandbox.sh key <wtype args>`                               | `key j`, `key -k Return`, `key -k Escape`                           |
| `sandbox.sh move\|click <x> <y>` / `wheel <x> <y> <n>`      | Pointer; `n` clicks down, negative for up                           |
| `sandbox.sh ipc <target> <function> [args]`                 | DMS's own IPC, as `dms ipc call` takes it                           |
| `sandbox.sh shot [name]`                                    | Screenshot; prints the PNG path — open the image file to inspect it |
| `sandbox.sh log [regex]`                                    | The shell's log, filtered                                           |
| `sandbox.sh status` / `sandbox.sh down`                     | Is it up / stop everything in it                                    |

The run dir is `/tmp/dms-sandbox/<dir-hash>/`, one per working directory. `run` and `bg` get the sandbox's environment, so resolve anything that needs nix or your real `HOME` before the call, and pass it in.

## The loop

```bash
S="<skill-dir>/scripts/sandbox.sh"   # substitute this skill directory's absolute path
bash "$S" up --plugin path/to/plugin=myPlugin
bash "$S" log 'myPlugin|TypeError|ReferenceError|is not a type'
bash "$S" ipc widget toggle myPlugin
bash "$S" shot open
```

Read the log first: a QML error names its file and line. Then read the screenshot, since a plugin can load cleanly and still draw wrong. After a QML edit, run `up` again; there is no reload.

## Traps

- Files a plugin's Nix build adds are missing from the working tree, so a `Cannot open` on one of them means nothing here.
- Without `niri`, focus goes to sway's rules, so check anything about clicking a layer surface for keys on your real compositor too.
- A popout opened with `ipc` takes the keyboard; the plugin only sees `key` while it is open.
- `wtype` waits for the seat: `key` right after `up` can land before a surface has focus. Take a `shot` when a key seems ignored.
- Never link a sandboxed Claude to your real `settings.json`. It rewrites that file through the link, which replaces a home-manager symlink with a plain file and makes the next switch fail with `would be clobbered`.
- Never stop a sandbox by process name. The live shell runs the same store paths; `down` finds them by their runtime dir.
- After a switch, the live shell can still draw the old QML. Nix store files all carry mtime 1970 and the plugin's path never changes, so Quickshell's compiled cache (`~/.cache/quickshell/qmlcache`) is hit as if nothing changed, and `systemctl --user restart dms` alone doesn't help. Delete that directory, then restart `dms`. The sandbox has its own cache, so it never shows this.
