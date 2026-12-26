---
name: prune-comments
description: "Cut comments and docstrings in a diff, branch, repo or path to what the code cannot say. Use only when the user asks to prune or trim comments, never unasked after writing code."
argument-hint: "[hard] [diff|touched|branch|repo|<path>] [instruction]"
metadata:
  version: 0.2.1
  summary: "Cuts comments and docstrings down to the load-bearing why."
  category: clean-up
---

Cut comments and docstrings down to what a reader can't cheaply recover from the code.

- A comment fails in one of three ways:
  - verbose: it says what the code already says;
  - coupled: it talks about another place (a file, a caller, a list kept elsewhere, the diff that produced it), so it must be edited whenever that place changes, and nobody remembers to;
  - false: the code beside it contradicts it. Point to the contradicting code before calling a comment stale; age is no evidence. When it states a contract the code breaks, the code may be the wrong side: report both and edit neither.
- A short comment that names another file can be worse than a long one that only describes its own line.
- Every edit drops a claim or repairs a reference. A comment whose claims all stay keeps its wording, wrapping and width: a rephrasing that saves three words is a diff to review for nothing. A rewrite holds only facts from the original or from code you read.
- A contract may grow when callers need an omitted precondition, side effect, error or unit. Preserve executable directives, license text and comments consumed by tools.

## Arguments

Up to three things, in any order:

- a scope from the list below, `diff` when none is given;
- `hard`, for the bar under [Hard](#hard);
- anything else is the owner's instruction for this run (`since the last push`, `keep the five that matter most`, `amend`, `no commit`). It overrides the defaults in this file.

## Scope

- `diff` (default): only comments and docstrings added or changed in the uncommitted diff, staged and unstaged (`git diff HEAD`), plus untracked files (`git ls-files --others --exclude-standard`). Comments you didn't just touch are off-limits.
- `touched`: every comment in any file the diff touches.
- `branch`: everything changed on this branch vs the default branch.
- `repo`: the whole repository.
- a path, or several: those files or directories only.

When the scope holds no comments, as a clean tree does under `diff`, ask once which scope was meant. Offer the ones that hold some, with their file counts (the branch, the last commit, the repository), and carry on with the answer in the same run.

Gathering the set:

- Use git: `git diff HEAD` plus `git ls-files --others --exclude-standard` for `diff`, `git diff <base>...HEAD` for `branch`.
- For `diff` and `branch`, edit only added or changed hunks (plus whole untracked files in `diff`). `touched`, `repo` and a path cover whole files.
- Skip generated and vendored files; the generator or upstream rewrites their comments.

Some text looks like a comment and is in range only when the owner names it:

- Help text is program output: an argparse `help=`, a docstring that becomes `--help`, a justfile `[doc]`. A comment inside a string literal ships with the artifact.
- A prose file (Markdown, a README) named as the path gets the same bar passage by passage: cut what restates the code and repair coupled references. Whether the page should exist is `prune-docs`'s question.

## Procedure

1. Resolve the arguments and gather the target lines.
2. Rule on every comment in scope against [the bar](#the-bar-each-comment-must-clear) (or [Hard](#hard) when `hard` is set): delete, cut, repair, keep or report.
   - A keep names what the code can't say. When, having read the code, you can name nothing the comment adds, delete it. When it claims something you can't check, keep it and report it: a wrongly kept comment costs a line, a wrongly deleted trap costs a bug.
   - Check a coupled claim before ruling on it: `test -e` the path, grep the caller or symbol.
3. Edit in place.
4. Prove the edits touched comments only, in two halves:
   - Structure: where a parser drops comments (`nix-instantiate --parse`, the TypeScript compiler's AST, `python -m ast` for files whose docstrings you left alone), the parse is identical before and after. Elsewhere every changed line is a comment.
   - Directives: no parse sees a deleted one, so search the removed lines for suppressions, build tags and directives (`@ts-`, `noqa`, `type:`, `eslint-disable`, `oxlint-disable`, `prettier-ignore`, `fmt:`, `pragma:`, `//go:build`, `#[allow`, `shellcheck disable`, `nolint`, `SPDX-`).
5. Run the formatter and the applicable project checks.
6. Commit, where the edits stand apart from other work:
   - In `diff` and `touched` they join the uncommitted change: leave them unstaged. The same holds for a file that carries uncommitted changes of its own.
   - In `branch`, `repo` or a path, commit them as one commit by the repository's conventions, staging only the files this pass edited. Never push.
   - `amend` folds each edit into the unpushed commit that introduced its line (`git commit --fixup`, then `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <base>`).
7. Report the scope covered, each rewrite with its before and after, the claims left unresolved, which proof step 4 used, and the commits made or rewritten. Skip the inventory of unchanged comments; a scope that needed no edits is a good result.
   - In `repo` scope, when one habit produced most of the cuts (plan references, caller lists, narrated lines), name it and offer the line for the agent instruction file that would stop it, in that file's style. Write it only on a yes.

## The bar each comment must clear

Keep a comment only if it works at a different level than the code:

- the load-bearing why: intent, a gotcha, a non-obvious tradeoff or constraint;
- a one-line intuition over a dense multi-line block;
- precision the code doesn't state: units, bounds, invariants.

Otherwise:

- Same-level restatement, narrating the line it sits on: delete. A one-line summary over a block sits higher and may stay.
- Multi-line where one line suffices: keep the claim that earns its place, as a full sentence at the file's comment width.
- What remains says no more than the name beside it (`/* The home page's styles. */` in `home.css`): delete it whole.
- Recoverable with one lookup (a stdlib call's semantics, a flag's meaning): drop. Compressed domain knowledge that would cost a textbook or RFC dive stays.
- Coupled to something outside itself — read [the coupled-comments reference](references/coupled.md) whenever you see any of the seven tells:
  1. positional references (`file:123`, `see above`, unpinned branch links, stale paths);
  2. caller/consumer lists (`used by …`, `@see` lists);
  3. keep-in-sync markers (`mirrors`, `must match`, `also update`);
  4. inventories and counts of another source of truth (`the 3 backends`, restated constants, module content lists);
  5. change narration and plan references (`added`, `per review`, `Phase 2`, plan-bound TODOs);
  6. implementation details inside interface docstrings (`internally`, private helpers, step lists);
  7. per-file headers (`File:`, `@author`, yearly copyright bumps).
- Docstrings: judge the contract from the caller's point of view, including generated reference and editor hover. A docstring that stays opens with what the thing does or returns; cut the detail under that sentence that fails the bar. Where the language's convention or a lint (`missing_docs`, ruff `D1xx`, Go's exported names, Javadoc) expects a doc comment on a public symbol, trim it to that sentence and keep it; elsewhere one that only restates the name goes whole.

How to judge:

- Measure against a reader who has only the source tree: no plan doc, no PR description, no chat transcript.
- For a code comment, one line often suffices. Keep enough to explain the constraint.

## Hard

Use only when `hard` is passed. For code its owner alone maintains, read by the owner, their agents and git history. One question replaces the bar: **would losing this comment cost a bug, or real time rediscovering it?** When unsure, delete.

- Keep, one line each: a trap (code that looks wrong or removable, or a constraint that breaks silently when tidied up), manual setup the tree can't show (a hand-set secret, a DNS record), or a value whose source is unguessable.
- Delete whole, without compressing first: file and module headers, rationale for ordinary choices, cross-references grep answers, anything one lookup away.
- Published docstrings and script usage headers keep the normal bar: both are the interface.

```text
# lock order: accounts before ledger, or the nightly job deadlocks
// keep the .toList(): the lazy view escapes the transaction scope
# 4 MiB is SQS's hard cap, not a tunable
```

Most files end with a handful of comments of this shape.
