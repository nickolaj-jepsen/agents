---
name: land
description: "Take finished work to landed commits or a PR via wt land."
disable-model-invocation: true
argument-hint: "[local|pr|draft|pr on green] [worktree-or-branch]"
metadata:
  version: 0.1.1
  summary: "Takes finished work to landed commits or a PR, after checks and a review gate."
  category: plan-build-ship
---

# land

## Requirements

- Requires `wt`. The PR endings also need `gh` and an `origin` remote.
- If `wt` is missing, stop and say so: every ending lands through `wt land`.

## Modes

The mode comes from where the work is checked out, never from memory.

| Mode        | When                                                       | Local ending                                                                          |
| ----------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| worktree    | cwd or the argument is a worktree (`wt list --json <t>`)   | `land local`: rebase onto `<default>`, close the folder                               |
| root branch | the primary checkout is on a branch other than `<default>` | `land local`: rebase, then the root switches to `<default>` and the branch is deleted |
| root main   | the primary checkout is on `<default>`                     | `commit`: the commits stay on local `<default>`, nothing is pushed                    |

- No argument means the checkout holding cwd. An argument names a worktree, or the branch checked out in the primary checkout.
- `<default>` is `wt`'s: the branch `origin/HEAD` names, else `main`, else `master`.

## Ending from the request

The request (the words after `/land`, or what the user asked for) can name the ending; the rest of it names the target.

| Words                                                   | Ending                                                     |
| ------------------------------------------------------- | ---------------------------------------------------------- |
| `local`, `merge`, `direct`                              | land local; in root main, commit onto `<default>` and stop |
| `pr`                                                    | PR for review: opens it, never merges                      |
| `draft`                                                 | draft PR                                                   |
| `pr on green`, `green`, `automerge`, "merge when green" | PR merged on green                                         |

- Only an explicit ask merges a PR: `pr` alone opens one and stops.
- In root main, `local`, `merge` and `direct` shape the commits onto `<default>` and run the checks, then stop: no `wt land`, no push. Everywhere else they land local.
- No ending pushes `<default>`. The user asks for a push separately, after the land.
- A named ending skips the gate's question: print the block and land. It still stops at the gate when checks are red, or when commits not from this task would land.
- "Land it" with no ending named asks at the gate.

## Spine

1. **Resolve the target and its mode** (see Modes).
2. **Preflight** from plumbing: `wt list --json <target>` for a worktree, `git branch --show-current` for the root, `git log <default>..HEAD` (root main: `git fetch origin <default>` then `git log origin/<default>..<default>` and `git rev-list --left-right --count <default>...origin/<default>`), and for the PR endings `gh pr view --json number,state,isDraft,url`. If preflight hits an abnormal state (such as nothing to commit, already landed, `<default>` checked out in a worktree or root holding a `gh stack`, mid-rebase/merge/bisect, detached HEAD, branch behind/diverged/unmounted, existing/merged/closed PR, unrelated-only dirty tree, missing `origin` remote, unauthenticated `gh`, or nothing new since the last gate), read [references/entry-states.md](references/entry-states.md) before proceeding.
3. **Shape commits** (see Commits) when the tree is dirty, before anything else in every mode and for every ending. In a worktree this means committing on its branch first: `wt land` lands only commits, and refuses uncommitted changes. In root main they go straight onto `<default>`.
4. **Fold fixups** if any subject starts with `fixup!` or `squash!`: `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <merge-base>`. In root main only over unpushed commits.
5. **Run the repo's checks** (see Checks).
6. **Gate** (see Gate), unless the request named the ending (see Ending from the request). Otherwise nothing is landed before the user answers.
7. **End** with one `wt land` (see Endings), or, for `commit` in root main, at the commits. Whenever it names a live process in a checkout it moved (a fast-forward, a rebase, or the root switching branch), notify the session there what changed (e.g. pi `send_message`, Claude `SendMessage`); if the harness has no session-messaging tool, highlight the warning in your final report for the user.
8. **Report** what landed, what was left behind, and what `wt land` said about the worktree or the root's branch.

## Gate

- Print the block, then ask. Use the harness's question tool when it has one (e.g. pi `ask_user_question`, Claude `AskUserQuestion`); otherwise end the turn with `Reply with one of: …`.
- Ambiguous answers ("ok", "sure") are not consent, and an earlier "just land it" names no ending, so it does not skip the gate.

```
LAND <branch> → <default>
commits (2)
  108be2bb fix(statusline): keep the branch name beside a worktree path
  5c1a2f30 feat(land): name every ending's commands
diff     8 files, +390 −66
checks   just fmt ✓ · just build desktop ✓ · just check ✓
base     local main 2 ahead / 0 behind origin/main
state    worktree clean · not pushed · no PR
left     4 unrelated dirty paths, not mine: modules/programs/comma.nix …
Nothing is landed until you answer.
```

- Root main heads the block `LAND main → origin/main` and lists every commit in `origin/<default>..<default>`. Commits this session didn't make are marked `(not from this task)`, and the count says how many: `commits (3, 1 not from this task)`. They land too; to land without them, the user stops here.
- The four destinations fill the button cap:
  - worktree and root branch: `land local · draft PR · PR for review · PR merged on green`
  - root main: `commit · draft PR · PR for review · PR merged on green`
- "Revise the commits" is free text, not a fifth button.
- When checks are red, the buttons become `fix and amend · land anyway · draft PR · stop`, and the block shows the first failing line plus the log path.
- Fixing means: fix, amend (or `git commit --fixup=<sha>` while unpushed), re-run the checks, gate again. No unattended retry loop.

## Checks

- Run whatever the repo documents in `AGENTS.md`, `CLAUDE.md`, or its task runner (`package.json`, `justfile`, `Makefile`, etc.).
- If nothing is documented, run the test command you can see and say which one you ran.
- Checks run on the tree that will land: after commit shaping, and again after any revision.
- When the base has commits the branch lacks (`git rev-list --count <branch>..<base>` is not 0), that tree is the rebased one, not the branch tip, and `wt land --dry-run` only says what would happen. The base is `<default>`, or `origin/<default>` for a PR from a branch never pushed. Check the candidate in a detached worktree inside a subshell with an `EXIT` trap, which moves no branch and never leaks the worktree or temp directory:

  ```bash
  (
    set -e
    tmp=$(mktemp -d)
    candidate="$tmp/candidate"
    trap 'git worktree remove --force "$candidate" 2>/dev/null || true; rm -rf "$tmp"' EXIT
    git worktree add --detach "$candidate" <branch>
    git -C "$candidate" rebase --no-update-refs <base>   # rebase.updateRefs would move branches; on a conflict, the subshell exits, the trap removes the candidate, and you report the conflict at the gate
    (cd "$candidate" && <the repo's checks>)            # install its dependencies first when they need any
  )
  ```

- Report each check as the command plus its outcome; never write ✓ for "probably fine".
- Create `/tmp/land` first (`mkdir -p /tmp/land`), sanitize `/` in the branch name (`${branch//\//-}`), keep a red check's full log at `/tmp/land/${branch//\//-}-<check>.log`, and quote its first failing line.

## Commits

- **Split by concern, not by file:** a refactor, the feature built on it, an unrelated fix, and formatting or generated churn each get their own commit, ordered so each builds on the last. **Capped at about five**; one minimum. More than that means the task should have been split: say so instead of producing a dozen commits.
- Stage **only paths this task touched**. Anything else goes in the block as `left: N unrelated paths, not mine`. No `git add -A`. This matters most in the primary checkout, which other sessions share. Don't commit work you can't explain.
- **Style:** the repo's first (`AGENTS.md`, `CONTRIBUTING.md`, a commitlint config, the last ~20 subjects), else Conventional Commits (`type(scope): summary`). Imperative subject ≤72 characters; a body only for a why the diff doesn't show.
- Leave out secrets, debug output and scratch files.
- Do not rewrite existing commits. The two exceptions are folding fixups and an explicit "squash this branch".
- Amend only while unpushed. After a push, a fix is a new commit; `wt` never force-pushes.
- A tip commit with the trailer `Wt-Wip: 1` is what `wt close` saved from an unfinished tree; `wt land` refuses it. Reshape it into real commits (`git reset --soft HEAD~`, then commit) before the gate.

## Endings

| Answer             | Command                                            | What happens                                             |
| ------------------ | -------------------------------------------------- | -------------------------------------------------------- |
| land local         | `wt land <target>`                                 | rebase onto local `<default>`, fast-forward it           |
| commit (root main) | none                                               | the commits stay on local `<default>`; nothing is pushed |
| draft PR           | `wt land --draft <target> --title … --body-file …` | push and open a draft PR                                 |
| PR for review      | `wt land --pr <target> --title … --body-file …`    | push and open a ready PR; the user merges on GitHub      |
| PR merged on green | `wt land --green <target> --title … --body-file …` | open it, then merge with `--rebase` once checks pass     |

- For any PR ending (`draft PR`, `PR for review`, `PR merged on green`), read [references/pr.md](references/pr.md) to write the `--title` and `--body-file`.
- In root main, the PR endings add `--branch <type>/<slug>`, named from the title (`feat/zed-open-paths`). `wt` moves the unpushed commits onto that new branch, switches the root to it at the same commit (no file moves), resets local `<default>` to `origin/<default>`, then lands it as a root branch.
- A worktree closes after every ending, unless this session is inside it. It then stays open, and `wt` prints the commands that close it from outside: report them. Never close, drop or delete a worktree or the root's branch yourself — `wt land` closes what it can, and the rest is the user's `wt close` or `wt clean`.
- A root branch:
  - `land local` leaves the root on `<default>` with the branch deleted.
  - Through a PR, the root stays on the branch until the PR merges. Once `--green` sees the merge, `wt` switches the root to `<default>`, fast-forwards it to origin's and deletes the branch. When GitHub auto-merges later, rerunning `wt land --green` does that cleanup.
- A branch never pushed is rebased onto `origin/<default>` first, so the PR holds only this task's commits. When that conflicts, `wt` says so: report the line and offer `land local`.
- `--green` returns at once when `<default>` requires checks: GitHub auto-merges. Otherwise it waits for the checks (default `--timeout 30m`); a timeout is a resume, so rerun it, in the harness's background runner (e.g. pi `bg_run`, Claude `Bash(run_in_background)`, or an async shell command) when the wait may be long. Red checks stop it with the failing names: start the fix loop.
- A worktree holding a `gh stack` lands the whole stack: `gh stack submit`, and for `--green`, `gh stack merge` once every layer is green.
- After a worktree's merge, `wt` prints the pull line for the primary checkout when local `<default>` is behind. Report it; don't run the pull yourself.
- Never open a second PR for the same branch: `wt land --pr` finds and reuses the open one.
