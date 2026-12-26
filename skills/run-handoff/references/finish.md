# Finish

Run this sequence when "Done when" passes, or when every remaining item is parked or downstream of a parked one.

1. If the base moved, rebase onto it once. Then run the plan's "Done when" checks on the final tree.
2. Run the final review, and the security review if the plan's Risks name untrusted input. Fix and verify per [reviews.md](reviews.md).
3. Stop every worker and alarm still running. Fold `fixup!` commits into the commits they repair with `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <base>` (rather than an ad-hoc rebase script), so the branch reads as logical changes; a rewrite that leaves `git rev-parse HEAD^{tree}` unchanged keeps its check results. Write the retro.
4. Report in chat: what is done, with check results; what is parked and on what; failures and skips, stated plainly; every ruling, since each is a decision the owner may want to reverse; the review notes left unfixed; what the run cost; the retro; the branch and the worktrees left.
5. Ask, in one round, every unanswered question under "For the owner", with what was done meanwhile as the recommended answer. Use the harness's question tool when they fit. Build what the answers call for.
6. Never land, push or archive unasked — landing is the owner's call. After reporting the finished branch (naming anything still unanswered or parked first), offer next steps: landing the branch (locally or via PR) and, once it has landed with no parked items left, archiving the plan directory to `plans/history/<slug>/`. Act on either only on a yes.
