# PR body

Read this when writing the `--title` and `--body-file` for a PR ending (`draft PR`, `PR for review`, or `PR merged on green`).

- Guidance lives in HTML comments, so it never survives into review.
- Delete sections that don't apply rather than leaving `N/A`.

```markdown
<!-- Why: the symptom or missing capability today, and the outcome wanted. Not the diff. -->

## Why

<!-- One line per commit or subsystem. -->

## What

<!-- Commands actually run, with their output. "CI passes" is not a result. -->

## Verify

<!-- Only if it can bite later: excluded commits, stale base, migration, restart. Delete otherwise. -->

## Notes
```

- Title: the single commit's subject, or for several a `type(scope): summary` line in the same style, ≤72 characters.
- Body: 5–15 lines for a 1–5 commit change. If it needs more, the branch should be split.
- No "Generated with", no `Co-Authored-By`, no checklists, and no account of the session's detours.
- Distill logs to the failing line instead of pasting them.
- A draft PR adds `unfinished: <what's left, which check fails>` at the top.
