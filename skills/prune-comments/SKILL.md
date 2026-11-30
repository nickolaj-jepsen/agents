---
name: prune-comments
description: Cut the comments and docstrings in a diff, branch, repo or path down to what the code cannot say, keeping caller contracts and traps. `hard` keeps only the traps. Use prune-docs to decide whether a prose page should exist.
disable-model-invocation: true
argument-hint: "[hard] [diff|touched|branch|repo|<path>] [instruction]"
metadata:
  version: 0.1.0
  summary: "cuts comments and docstrings down to the load-bearing why."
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
- `hard`, for the bar under "Hard";
- anything else is the owner's instruction for this run (`since the last push`, `keep the five that matter most`, `amend`, `no commit`). It overrides the defaults in this file.

## Scope

- `diff` (default): only comments and docstrings added or changed in the uncommitted diff, staged and unstaged (`git diff HEAD`). Comments you didn't just touch are off-limits.
- `touched`: every comment in any file the diff touches.
- `branch`: everything changed on this branch vs the default branch.
- `repo`: the whole repository.
- a path, or several: those files or directories only.

When the scope holds no comments, as a clean tree does under `diff`, ask once which scope was meant. Offer the ones that hold some, with their file counts (the branch, the last commit, the repository), and carry on with the answer in the same run.

Gathering the set:

- Use git: `git diff HEAD` for `diff`, `git diff --name-only <base>...HEAD` for `branch`.
- For `diff` and `branch`, edit only added or changed hunks. `touched`, `repo` and a path cover whole files.
- Skip generated and vendored files; the generator or upstream rewrites their comments.

Some text looks like a comment and is in range only when the owner names it:

- Help text is program output: an argparse `help=`, a docstring that becomes `--help`, a justfile `[doc]`. A comment inside a string literal ships with the artifact.
- A prose file (Markdown, a README) named as the path gets the same bar passage by passage: cut what restates the code and repair coupled references. Whether the page should exist is `prune-docs`'s question.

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
- Coupled to something outside itself: see "Coupled comments".
- Docstrings: judge the contract from the caller’s point of view, including generated reference and editor hover. A docstring that stays opens with what the thing does or returns; cut the detail under that sentence that fails the bar. Where the language's convention or a lint (`missing_docs`, ruff `D1xx`, Go's exported names, Javadoc) expects a doc comment on a public symbol, trim it to that sentence and keep it; elsewhere one that only restates the name goes whole.

How to judge:

- Measure against a reader who has only the source tree: no plan doc, no PR description, no chat transcript.
- For a code comment, one line often suffices. Keep enough to explain the constraint.

## Hard

For code its owner alone maintains, read by the owner, their agents and git history. One question replaces the bar: **would losing this comment cost a bug, or real time rediscovering it?** When unsure, delete.

- Keep, one line each:
  - a trap: code that looks wrong, redundant or removable and is load-bearing, or a constraint that breaks silently when someone tidies up;
  - manual setup the tree can't show: a secret set by hand, a DNS record;
  - a value whose source is unguessable.
- Delete whole, without compressing first: file and module headers, rationale for ordinary choices, cross-references that grep answers, anything one lookup away.
- Docstrings a doc generator publishes, and a script's usage header, keep the normal bar: both are the interface.

```text
# lock order: accounts before ledger, or the nightly job deadlocks
// keep the .toList(): the lazy view escapes the transaction scope
# 4 MiB is SQS's hard cap, not a tunable
```

Most files end with a handful of comments of this shape.

## Coupled comments

Each pattern lists its tells, what to do, and when it stays.

### Positional references

- Tell:
  - `path/to/file.ext:123`, `line 88`, `L42` meaning a source line;
  - `github.com/…/blob/(main|master|HEAD)/…#L40`;
  - `see above`, `the function below`, `# handled in src/auth/session.ts`;
  - links to Slack threads, Google Docs or localhost with no summary of the point.
  - A path token that fails `test -e` is already stale.
- Do:
  - Delete when the code reads fine without it.
  - Otherwise point by name, which grep, LSP and rename tooling resolve: `see parse_header`, or the language's checked link syntax (`{@link Foo}`, rustdoc ``[`Foo`]``, Sphinx `:func:`).
  - Pin an unavoidable URL to a SHA or tag, and summarize the point inline so the comment survives the link dying.
  - A stale path: fix it if the target is obvious, else delete.
- Keep: SHA-pinned permalinks; external specs by section (`RFC 9110 §15.5`); upstream issue links; one pointer to an existing doc that holds the explanation (`see docs/secrets.md`).
- Not a finding: `L1` cache, `layer 2`, `line 1 of the header` in protocol code.

```text
# see utils/headers.py:142 for the format       → # format: see parse_header
// fix from github.com/x/y/blob/main/a.go#L40   → // workaround for x/y#812 (keepalive drops first frame)
```

### Callers and consumers

- Tell: `(used|called|consumed|imported) (by|from|in) …` naming specific callers; `the admin dashboard and billing worker use this`; `See also:` / `@see` lists of more than two; a docstring mostly about who else exists.
- Do: grep the named caller; if it's a plain call site, delete. If a caller imposes a real constraint, state the constraint, not the caller.
- Keep: callers grep can't find: reflection or string dispatch, framework hooks, cron/queue/webhook entry points, config or template invocations, another repo.
- Not a finding: preconditions the caller establishes (`caller holds mu`); that's contract.

```text
# Used by checkout and the mobile API.   → delete if this only names two callers.
# Keep the legacy field: released mobile v2 clients still read it.   → keep when verified.
```

### Keep-in-sync markers

- Tell: `mirrors`, `same as`, `keep in sync with`, `must match`, `also update`, `if you change this, change …`, followed by another file, symbol or system.
- Do:
  - The marker is the only thing flagging a duplication, so deleting it alone makes things worse. Keep it.
  - Name the other site by symbol; use a path only when the other side has none (e.g. SQL or YAML).
  - Report the duplication. Removing it is a design call outside this skill.

### Inventories and counts of another source of truth

- Tell:
  - a comment listing what lives elsewhere: env keys, directory contents, enum members, providers, config fields, routes, flags;
  - counts of it (`the 3 backends`, `all 5 event types`);
  - a value restated from a constant in another file (`# retries 3 times` when `MAX_RETRIES` lives in config);
  - module docstrings inventorying the file (`This file contains X, Y, Z`).
- Do:
  - Delete the list, or point at its source by name (`see Provider enum`, `keys: .env.example`).
  - Drop the count or say "all".
  - Name the constant instead of its value.
  - Module docstrings state purpose and invariants, not contents.
- Keep: the list _is_ the source of truth (the only spec of an exhaustive match); an external contract nothing in-repo encodes; a count the adjacent code enforces (`# exactly 3 bytes: R, G, B`).
- Not a finding: unit-only comments (`# seconds`).

### Change narration and plan references

- Tell: a change verb about this code (`added`, `updated`, `fixed`, `replaced`, `moved`, `newly added`, `NEW:`, `FIX:`); `per review`, `as discussed`, `PR #123`; plan or phase references (`Phase 2`, `per the migration plan`, `plan.md step 3`); `Revision History`, `Last updated` blocks.
- Not a finding: the same words as domain terms (`Fixed-point math`, `Removed entries are tombstoned`).
- Review, don't auto-delete: `previously`, `no longer`, `instead of`, `now uses`, `as of <date>`.
  - Act only when the comment makes sense solely to someone who read the diff or the conversation.
  - The same words appear in real why-nots (`use X instead of Y: Y deadlocks`) and algorithm names (`phase 1 of two-phase commit`).
- Do:
  - Delete the narration; git history holds it.
  - If a lasting why is buried in it, rewrite that as a present-tense comment about the current code.
  - A TODO survives when it is self-contained: a tracker reference (`TODO(#812)`), or a concrete condition that stands without the plan (`remove after v2 migration ships`). Rewrite a plan-bound one to that if recoverable, else report it.
- Keep:
  - deprecations with a removal target (`@deprecated since 3.2, removed in 4.0`), and `versionadded`/`versionchanged` in published docs;
  - a rejected alternative when the reason still constrains the code;
  - an incident cited because it _is_ the constraint (`don't batch: double charges, INC-123`);
  - a workaround with its removal condition (`drop once lib >= 2.4`);
  - files whose job is recording a change (migrations).

```text
// Updated to use the new client per review; old one timed out
→ // 5s client timeout: upstream drops idle sockets at 6s
```

### Implementation in interface docs

- Tell: a public docstring naming private identifiers or helpers; `internally`, `under the hood`, `first it … then it …`, `uses a dict`; numbered lists of internal steps.
- Do:
  - Keep only the contract: behaviour, params, errors, invariants.
  - Move a genuinely tricky step to an inline comment beside the code; drop the rest.
  - A contract you can't state without the implementation is a design smell: report it.
- Keep: traits callers depend on (`O(n log n)`, `not thread-safe`, `blocks on network I/O`, `cached for 60s`), observable side effects and their order, references to other public API (`same as load() but async`).

### Per-file headers

- Tell: `File: utils.py`, `@author`, `Maintainer:`, `Copyright (c) 2019-2025` ranges bumped yearly.
- Do:
  - Delete `File:` lines and authorship; git log holds them.
  - Never edit copyright or license headers. Report them; that's the legal owner's call.
- Keep: legally required headers; upstream headers in vendored files; `DO NOT EDIT, generated by X` banners.

## Examples

Same-level restatement, delete:

    - // increment the counter
      counter += 1

Over-long why to minimal why (real case):

    - # aarch64 emulation so this x86_64 host can cross-build the Raspberry Pi
    - # kiosk SD image (~/dev/kiosk). Some derivations run target binaries at
    - # build time (e.g. writeShellScript's bash -n), which fails without binfmt.
    + # The kiosk image build runs ARM binaries on this x86 host.
      boot.binfmt.emulatedSystems = ["aarch64-linux"];

- The code already says it enables aarch64 emulation; that's the what.
- Preserve the reason emulation is needed during the build.

Plan reference, delete:

    - // Phase 2 of the auth migration: new token validator, replaces legacy_check
      fn validate_token(token: &str) -> Result<Claims, AuthError>

- The plan isn't in the tree, and git blame already says what this replaced.
- Nothing here survives a rewrite to "why does this code exist", so delete rather than compress.

Docstring carrying its weight, leave it:

    def settle(txn, *, retries):
        """Finalize txn; retry transient lock errors up to `retries` times.

        Raises LockError if still locked after the last retry.
        """

## Procedure

1. Resolve the arguments and gather the target lines.
2. Rule on every comment in scope: delete, cut, repair, keep or report.
   - A keep names what the code can't say. When, having read the code, you can name nothing the comment adds, delete it. When it claims something you can't check, keep it and report it: a wrongly kept comment costs a line, a wrongly deleted trap costs a bug.
   - Check a coupled claim before ruling on it: `test -e` the path, grep the caller or symbol.
3. Edit in place.
4. Prove the edits touched comments only, in two halves:
   - Structure: where a parser drops comments (`nix-instantiate --parse`, the TypeScript compiler's AST, `python -m ast` for files whose docstrings you left alone), the parse is identical before and after. Elsewhere every changed line is a comment.
   - Directives: no parse sees a deleted one, so search the removed lines for suppressions, build tags and `@ts-`, `noqa`, `type:` shapes.
5. Run the formatter and the applicable project checks.
6. Commit, where the edits stand apart from other work:
   - In `diff` and `touched` they join the uncommitted change: leave them unstaged. The same holds for a file that carries uncommitted changes of its own.
   - In `branch`, `repo` or a path, commit them as one commit by the repository's conventions, staging only the files this pass edited. Never push.
   - `amend` folds each edit into the unpushed commit that introduced its line (`git commit --fixup`, then an autosquash rebase).
7. Report the scope covered, each rewrite with its before and after, the claims left unresolved, which proof step 4 used, and the commits made or rewritten. Skip the inventory of unchanged comments; a scope that needed no edits is a good result.
   - In `repo` scope, when one habit produced most of the cuts (plan references, caller lists, narrated lines), name it and offer the line for the agent instruction file that would stop it, in that file's style. Write it only on a yes.
