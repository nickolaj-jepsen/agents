# Entry states

Read this only when preflight hits an abnormal state. Never re-implement a refusal `wt` already makes: `wt land` is the authority on landing, and its line is reported verbatim.

- Already landed, nothing dirty: a worktree (`wt list --json` shows `landed: true`) stops with "already on `<default>`; `wt close <name>` from outside it closes the worktree"; root main with a clean tree stops with "nothing to commit".
- Mid-rebase, merge or bisect, or a detached HEAD: stop with the exact finish-or-abort command. A rebase `wt land` paused resumes with `wt land --continue <name>` for a worktree, and without a name, from the root, for a root branch. `--abort` in its place puts the branch back.
- Root branch while `<default>` is checked out in a worktree, or the root holding a `gh stack`: `wt` refuses. Report it and offer the PR endings, or landing from a worktree.
- A branch checked out nowhere: `wt` refuses; it needs a worktree (`wt new <branch>`) or the root.
- Root main behind `origin/<default>`: show it in the gate's `base` line. `commit` doesn't care; never rebase `<default>` onto origin yourself.
- Remote ahead of the branch: stop with "`origin/<branch>` has N commits you don't have".
- History rewritten after a push: stop. `wt` never force-pushes; ask the user to push with `--force-with-lease` themselves, or open a new branch.
- PR already open: resume with requested changes first (`gh pr view <n> --comments`), then checks, then the ending again.
- PR merged: report the merge and the pull line; don't land twice. A root branch whose PR merged reruns `wt land --green` for the switch back.
- PR closed unmerged: stop and ask whether to reopen it or drop the branch (`wt drop` for a worktree).
- Dirty tree with none of it ours: stop with "nothing of yours to commit; N unrelated paths left behind".
- `gh` unauthenticated or no remote: offer only `land local` (worktree, root branch) with one line saying why; `commit` in root main.
- Nothing new since the last gate: legitimate; re-gate with `no new commits since the last gate`.
