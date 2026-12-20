---
name: open
description: Open the current checkout in an editor, file manager, or terminal, or open its repository, branch, commit, or PR on the forge.
---

# Open checkout and git links

Use the `open` MCP tools when the user asks to open the checkout or its git/forge links (`/open`, `/git`).

- Call `open_checkout` (with optional `cwd` and `app`) to list or launch configured apps from `~/.config/agents/open.json`.
- Call `git_links` (with optional `cwd` and `target`) to list or open repository, branch, commit, or pull request links on the forge.
