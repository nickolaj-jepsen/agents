# Changelog

## [Unreleased]

- **Breaking:** renamed from `chrome` to `prompt-frame`, which is what it draws: `chrome` read as the browser. Remove the old one (`pi remove ~/.nickolaj-agents/chrome`) and install this one in its place. Nothing else about it changes.

## [0.0.4] - 2026-12-15

- Rebuilt on the current shared code. Nothing about using it changes.

## [0.0.3] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.0.2] - 2026-11-30

- The border says which readings it drew, so one it had no room for is drawn by the footer's row instead of being dropped by both.
- **Breaking:** the line under the editor is no longer this plugin's. The model, the effort, the checkout, its branch, the other extensions' statuses, the cache alarm and the host's configuration file (`$PI_FOOTER_CONFIG`, which still reads `$PI_CHROME_CONFIG`) are now the [`footer`](../footer/) plugin. Install it beside this one. The border's readings come from it, and a session with this plugin alone keeps the border, its label and its title over pi's own footer.
- The editor's top border carries the session's readings: the share used of the model's window and the window itself, what the session was priced at, how fast the model answered, and the two chips that condense the transcript. The context pill opens pi's session tree.
- At 70 columns the footer keeps the model and the checkout it is working in, with the branch, instead of giving up the folder first.
- Another extension's footer statuses are drawn as one plain line each, with terminal sequences and newlines removed.
- The frame takes a host's own colours, watched providers, router models and short model names from the JSON file `$PI_CHROME_CONFIG`, and reports what in it does not parse.
- A measurement the host cannot give is left out rather than drawn as a zero.
- `waiting` also covers a peer approval another plugin holds for the agent outside any tool call, from the channel the [`claude-peers`](../claude-peers/) plugin publishes.
- A label the frame did not write — another extension's status, a catalogue model name, a provider's display name, the session's own name — loses every C0, DEL and C1 control, not only the terminal sequences a colour or a title uses.
- A checkout whose folder name carries a terminal sequence or a control character — and a branch name carrying a C1 control, which git accepts — is drawn as plain text in the footer, on the border's path and in the terminal title, and can no longer clear the screen or break the row.
- The checkout's Notes entry points are reachable again: open's folder menu carries the Notes row, and `/open plan` still opens the checkout's notes through the notes plugin.

## [0.0.1] - 2026-11-27

- First versioned release: the title, the editor's top border and the footer with the model and the checkout.
