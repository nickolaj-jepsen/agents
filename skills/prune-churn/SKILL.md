---
name: prune-churn
description: Remove change-amplifying tests, docs, and structure that break when unrelated code changes.
disable-model-invocation: true
argument-hint: "[diff|touched|branch|repo|<path>] [instruction]"
metadata:
  version: 0.2.1
  summary: "Removes tests, docs and structure that must change whenever something else does."
  category: clean-up
---

One question decides every finding: **when something else in the repo changes, does this have to change too, without catching a bug or telling a reader anything they couldn't get from the source of truth?** If yes, it is churn.

- A change that touches one behaviour should touch the code for that behaviour, its tests, and little else.
- This is about coupling, not verbosity.
- Comments and docstrings are out of scope, coupled ones included: `prune-comments` handles them. Whether a page should exist at all, and where project decisions are recorded, is `prune-docs`'s question. What a suite costs to run, and which tests guard what another already does, is `prune-tests`'s.

## Scope

The arguments name a scope, `diff` when none is given. Anything else in them is the owner's instruction for this run (`only the docs`, `amend`, `no commit`), and it overrides the defaults in this file.

- `diff` (default): what the uncommitted change added or modified, `git diff HEAD` plus untracked files (`git ls-files --others --exclude-standard`).
- `touched`: whole files the diff touches.
- `branch`: everything changed on this branch vs the default branch.
- `repo`: the whole repository.
- a path: that file or directory only.

For `diff` and `branch`, edit only added or changed hunks. Never touch gitignored, generated, vendored or lock files.

## What gets edited and what gets reported

| Area                                                          | Reference                                          | `diff` / `touched`              | `branch` / `repo` / path |
| ------------------------------------------------------------- | -------------------------------------------------- | ------------------------------- | ------------------------ |
| Tests                                                         | [references/tests.md](references/tests.md)         | edit                            | edit                     |
| Prose docs, agent instruction files                           | [references/docs.md](references/docs.md)           | edit                            | edit                     |
| Code structure (duplication, registries, indirection)         | [references/structure.md](references/structure.md) | fix what this change introduced | report                   |
| Repo and process (generated files, layout, session artifacts) | [references/repo.md](references/repo.md)           | fix what this change introduced | report                   |

- Each reference marks some findings report-only regardless of this table (cross-file duplicates, weakened tests, migrations); the reference wins.
- Structure and repo findings are design calls, and consolidating code wrongly is its own churn. Outside a fresh change they are reported with evidence, never refactored.

## Guardrails

- **Deleting a test must not lose coverage of production code.**
  - Delete only tests that exercise no production logic: mock-echo, tautological, restating a constant.
  - A deletion that would leave a production line uncovered is wrong: rewrite the test, or leave it and report.
  - Without coverage tooling, each deletion's verdict names what else covers the code, or why there is nothing to cover.
- **Brittle-but-valuable tests are rewritten, not deleted**: assert the observable outcome, not the path to it.
- **Never introduce doc tooling** or new test dependencies; use what the repo has.
- **Don't trade churn for abstraction.** Two similar copies are cheaper than one wrong abstraction.
- In `diff` and `touched` the edits join the uncommitted change: never stage or commit there. In `branch`, `repo` or a path, once step 6 passes, commit them by the repository's conventions, tests apart from docs, staging only the files this pass edited. `amend` as an instruction folds each edit into the unpushed commit that introduced its line (`git commit --fixup`, then `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <base>`). Never push.

## Procedure

1. Resolve scope and list the files.
   - Set aside generated, vendored and lock files, and files matching [references/repo.md](references/repo.md)'s session-artifact tells (those go to step 4 only).
   - If tests are in scope and the repo has coverage tooling, record coverage of the production files they reach now, as the baseline.
   - Done when every in-scope file is listed or set aside with its reason, and baseline coverage is recorded when available.
2. For `branch`, `repo` or a directory, mine history first: `python3 <skill-dir>/scripts/cochange.py [--branch <default-branch>] [pathspec]`.
   - It ranks files by _tag-along_ commits: commits where the file changed but nothing near it did. The `with` column names the directories it followed.
   - High-ranked tests and docs are where the churn lives; audit them first.
   - Hub files (registries, barrels, inventories) surface here too and feed step 4.
   - Open a few of the counted commits before citing a number. A commit is evidence when a refactor, an added feature or a bug fix still forced an edit to an existing test or doc. A behaviour change that edits its own test is the healthy case.
   - Done when co-change counts are mined (or skipped for `diff`/`touched`/single-file scopes) and representative tag-along commits are checked before citing numbers.
3. **One subagent per unit**, concurrently, each given its unit and only the matching references:
   - a test file with its own snapshot/golden files → [references/tests.md](references/tests.md)
   - all agent instruction files together (`AGENTS.md`, `CLAUDE.md`, rule files) → [references/docs.md](references/docs.md)
   - any other Markdown or prose doc → [references/docs.md](references/docs.md)

   Sizing and rules for the units:
   - Under ~5 files in `diff` scope, do it inline instead.
   - Without subagents, work the units sequentially in step-2 rank order.
   - Source files get no unit; step 4 covers them.
   - With dozens of units (`repo` scope), batch tests and small docs by directory into about 10 units; keep top-ranked step-2 files as units of their own.
   - Subagents may read and grep the whole repo but edit only their unit.
   - Tell them explicitly never to `git add` or commit, and to return one line per finding: `path:line  <deleted|rewritten|edited|report|route structure|route repo> (<why>)`.
   - Done when every unit has returned its verdicts or been audited sequentially.

4. Then, sequentially, one cross-file pass with [references/structure.md](references/structure.md) and [references/repo.md](references/repo.md) over the whole scope.
   - Give it the step-2 output, every `route` verdict from step 3, the session artifacts set aside in step 1, and the user's original request if you have it.
   - A knob or file the request asked for is never a finding.
   - In `diff`/`touched` fix what the change introduced; otherwise report.
   - Done when every cross-file pattern, routed verdict and session artifact has a fix (in `diff`/`touched`) or a report entry.
5. Tests and doc rows that step 4 names as covering only code it removed: delete them now. The coverage guardrail doesn't apply, since the production code is gone.
   - Done when every test and doc row covering only code removed in step 4 is deleted.
6. Verify:
   - Run the formatter, then the test suite (tests were edited, so this is not optional).
   - With no test suite, run the repo's own build, typecheck or eval, across every target or package the edits reach, not just the local one.
   - When tests were deleted, compare coverage against the step-1 baseline.
   - A test that newly fails means an edit was wrong: revert that edit, never the test. Tests removed in step 5 are exempt.
   - Done when formatter, tests (or fallback checks) and coverage comparison pass with no newly failing test.
7. Open the report with the scope covered and what it was compared against. Print the edit verdicts, one line each (e.g. `deleted (mock-echo, no production lines covered)`, `rewritten (snapshot → 3 targeted assertions)`, `list → pointer to --help`).
   - Then a **Report** section with every report and route finding from any step: sites, tag-along numbers when mined, the suggested shape.
   - Frame each one as coupling to remove, with any drift as its evidence, not as a bug in one site.
   - Findings without evidence go in a one-line **Considered, low** list ([references/structure.md](references/structure.md#report-shape)).
   - Then any content moved out of deleted session artifacts, for the PR description.
   - End with the commits made, or `review: git diff` where the edits stay uncommitted, the checks that passed, and suggest running `prune-comments <same scope>` for the comments this pass left alone.
   - In `repo` scope, when one habit produced most of the findings, name it and offer the line for the agent instruction file that would stop it (one line per habit, in that file's style). Write it only on a yes.
