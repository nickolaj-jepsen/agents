# Changelog

## [Unreleased]

- Loads by itself when you ask to prune or trim comments, and is told never to run unasked after writing code.
- `diff` scope now includes untracked files, `branch` scope inspects full hunks instead of file names only, and `amend` runs `git rebase --autosquash` non-interactively.
- Expands the post-edit directive check to cover common linter, formatter, compiler and SPDX comments.

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-30

- **Breaking:** outside `diff` and `touched` it now commits its edits as one commit, staging only the files it edited and never pushing. Say `no commit` to keep them in the working tree, or `amend` to fold each edit into the unpushed commit that introduced the line.
- `hard` as an argument keeps only the traps: comments whose loss would cost a bug or real time rediscovering something. Everything else is deleted whole, not shortened.
- Anything in the arguments beyond a scope is your instruction for the run (`since the last push`, `keep the five that matter most`) and overrides the defaults. Several paths can be named.
- With nothing to prune in the scope, such as a clean tree, it asks which scope you meant and carries on, where it used to stop.
- A comment is edited only to drop a claim or repair a reference; it no longer rephrases or re-wraps comments that keep everything they say.
- A doc comment that a lint or the language's convention requires is trimmed, not removed, and a comment the code contradicts is reported instead of resolved.
- A Markdown file named as the path is pruned by the same bar. Help text and comments inside string literals are left alone unless you name them.
- It checks that only comments changed, by comparing the parse before and after where the language allows and searching the removed lines for directives.
- After a `repo` run it names the habit behind most of the cuts and offers a line for your agent instruction file, written only if you say yes.

## [0.1.0] - 2026-11-25

- First versioned release.
