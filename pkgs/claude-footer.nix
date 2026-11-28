# `claude-footer`: Claude Code's native status-line command.
#
# Claude runs the program a `statusLine` setting names, writes one JSON object to its stdin and
# draws what it prints on stdout, so the command is a program on a path:
#
#   "statusLine": { "type": "command", "command": "${claude-footer}/bin/claude-footer" }
#
# The app's build is one bundled file (`dist/bin.js`) with nothing to install beside it, and its
# shebang asks for `node` on PATH; this wrapper names the pinned one instead, so the setting works
# in a session that has no Node of its own.
{
  lib,
  writeShellApplication,
  nodejs_24,
  # The app's build (`apps/claude-footer/dist`), from `pkgs/plugin-apps.nix`.
  app,
}:
writeShellApplication {
  name = "claude-footer";
  runtimeInputs = [nodejs_24];
  text = ''
    exec ${nodejs_24}/bin/node ${app}/bin.js "$@"
  '';
  meta = {
    description = "Claude Code's native status line: the model, its effort, the context, the cost and the checkout with its git";
    platforms = lib.platforms.unix;
  };
}
