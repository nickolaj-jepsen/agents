#!/bin/sh
# `record.sh <terminal|vscode>`: a package's `media` (terminal) or `media:vscode` task. Records the
# package whose folder it runs in, which the driver names from the folder, in the recording
# environment (`nix run .#media`): VS Code, the fonts and the tools the scenarios call.
set -eu

root=$(cd "$(dirname "$0")/../.." && pwd)
exec nix run "$root#media" -- node "$root/tools/drive/drive.ts" record --harness "${1:?terminal or vscode}"
