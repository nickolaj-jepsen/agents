The work is done and the tree is dirty. You type:

```text
/land
```

It sorts the changes into a few commits, runs the checks the repo documents, and stops:

```text
LAND orders-rate-limit → main
commits (2)
  3f0c9a1e refactor(orders): move the caller's id into its own module
  b7d2e604 feat(orders): limit POST /orders per caller
diff     6 files, +212 −31
checks   pnpm test ✓ · pnpm lint ✓
base     level with origin/main
state    worktree clean · not pushed · no PR
left     nothing
Nothing is landed until you answer.
```

You pick how it ends: land it locally, open a draft PR, open a PR for review, or open one that merges once its checks pass. Name the ending up front, as in `/land pr`, and it skips the question.

**What you have after:** the commits on `main`, or a pull request. A worktree the work was in is closed too, unless your session is inside it.
