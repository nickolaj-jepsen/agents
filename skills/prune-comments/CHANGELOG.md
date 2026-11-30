# Changelog

## [Unreleased]

- `hard` as an argument keeps only the traps: comments whose loss would cost a bug or real time rediscovering something. Everything else is deleted whole, not shortened.
- Anything in the arguments beyond a scope is your instruction for the run (`since the last push`, `and commit`) and overrides the defaults. Several paths can be named.
- With nothing to prune in the scope, such as a clean tree, it asks which scope you meant and carries on, where it used to stop.
- A comment is edited only to drop a claim or repair a reference; it no longer rephrases or re-wraps comments that keep everything they say.
- A Markdown file named as the path is pruned by the same bar. Help text and comments inside string literals are left alone unless you name them.
- It checks that only comments changed, by comparing the parse before and after where the language allows.

## [0.1.0] - 2026-11-25

- First versioned release.
