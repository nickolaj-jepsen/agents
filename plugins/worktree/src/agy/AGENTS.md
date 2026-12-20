# Worktrees (`wt`)

Use the `worktree` MCP tools (`wt_list`, `wt_new`, `wt_close`, `wt_land`) when managing git worktrees instead of raw `git worktree add`.

- `wt_new` creates or reopens a worktree on the requested branch and verifies HEAD matches.
- `wt_close` preserves uncommitted work on the branch rather than discarding it.
- Stay in the worktree for testing and follow-ups until the user asks to land or close it.
