# Changelog

## [Unreleased]

- **Breaking:** needs Claude Code 2.1.358 or later.
- Fixed Antigravity (`agy`) before 1.5.30 denying every question, subagent, swarm and workflow call with "tool call denied by pre-tool hook".

## [0.2.0] - 2026-12-25

- **Breaking:** needs Claude Code 2.1.352 or later.
- Added Antigravity (`agy`) hook support to publish `agents.session`, `agents.ask`, and `agents.children` labels in Herdr terminals.
- Its page lists Herdr's UI mods as a requirement: the Answer control and the subagent rows need them.

## [0.1.0] - 2026-12-15

- In a Herdr terminal, the question Claude Code or pi is asking you can be answered from Herdr's sidebar.
- The agent's row in the sidebar lists its subagents, Claude Code's and pi's: what each is doing, its state, its model and folder. They no longer take a terminal each.
- The terminal names the session in it, so `agents status` and `agents update --session` can find a session by its terminal.
- In pi, `/herdr` reports how many subagents the sidebar shows and whether Herdr answers.
