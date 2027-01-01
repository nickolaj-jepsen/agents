---
name: spec-review
description: "Review a diff separately for spec compliance and for the repo's standards."
disable-model-invocation: true
argument-hint: "[base-ref] [spec-path-or-issue]"
metadata:
  version: 0.3.0
  summary: "Reviews a diff separately for spec compliance and for the repo's standards."
  category: plan-build-ship
  credit: "Adapted from [Matt Pocock’s code-review](https://github.com/mattpocock/skills)."
---

Two-axis review of the diff between `HEAD` and a fixed point the user supplies:

- **Standards**: does the code conform to this repo's documented coding standards?
- **Spec**: does the code faithfully implement the originating issue / spec?

Both axes run as **parallel sub-agents** so they don't pollute each other's context, then this skill aggregates their findings. Start every sub-agent with a fresh context window.

## Process

### 1. Pin the fixed point

Whatever the user said is the fixed point (a commit SHA, branch name, tag, `main`, `HEAD~5`, etc.). If they didn't specify one, ask for it.

Capture the diff command once: `git diff <fixed-point>...HEAD` (three-dot, so the comparison is against the merge-base). Also note the list of commits via `git log <fixed-point>..HEAD --oneline`.

Before going further, confirm the fixed point resolves (`git rev-parse <fixed-point>`) and the diff is non-empty. A bad ref or empty diff should fail here, not inside two parallel sub-agents.

### 2. Identify the spec source

The spec is whatever states what this change was meant to do. Take the first of these that exists:

1. The path, issue or ticket the user supplied.
2. The plan the branch was built from: `plans/<slug>/HANDOFF.md` in the project's store, where `<slug>` is the name of the branch under review. The store is `.agents/store/` in the checkout the session started in; from another worktree, use its absolute path. A plan's requirements are its Goal, Scope, Owner decisions and each item's Outcome.
3. The plan agreed earlier in this conversation. Write it out for the **Spec** sub-agent as the outcomes and decisions that were agreed: it cannot see the conversation.

With none of these, skip the **Spec** sub-agent and report "no spec available". Don't ask for one.

### 3. Identify the standards sources

Search the repo for every file that documents how code should be written. When `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists, it must be on the list.

On top of whatever the repo documents, the Standards axis always applies the Fowler code-smell and test-smell baseline in [references/smell-baseline.md](references/smell-baseline.md) (documented repo standards override it; every baseline smell is a judgement call). Pass its path to the Standards sub-agent in step 4 when the sub-agent can read `<skill-dir>`, or paste `references/smell-baseline.md` if the sub-agent is sandboxed to the repository workspace.

### 4. Spawn both sub-agents in parallel

Spawn both fresh, read-only sub-agents in parallel and wait for both reports before aggregating.

**Standards sub-agent prompt** should include:

- The full diff command and commit list.
- The list of standards-source files you found in step 3, plus the absolute path to `<skill-dir>/references/smell-baseline.md` (or its contents if the sub-agent cannot read outside the repo workspace).
- The brief: "Read the listed standards files and `<skill-dir>/references/smell-baseline.md`. Report, per file/hunk where relevant, (a) every place the diff violates a documented standard: cite the standard (file + the rule); and (b) any baseline smell you spot, in the code or in the tests the diff adds: name it and quote the hunk. Distinguish hard violations from judgement calls: documented-standard breaches can be hard, but baseline smells are always judgement calls, and a documented repo standard overrides the baseline. Skip anything tooling enforces. Under 400 words."

**Spec sub-agent prompt** should include:

- The diff command and commit list.
- The path or fetched contents of the spec, or the plan as written out in step 2.
- The brief: "Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong. Quote the spec line for each finding. Under 400 words."

If the spec is missing, skip the Spec sub-agent and note this in the final report.

### 5. Aggregate

Present the two reports under `## Standards` and `## Spec` headings, verbatim or lightly cleaned. Do **not** merge or rerank findings, because the two axes are deliberately separate (see _Why two axes_).

End with a one-line summary: total findings per axis, and the worst issue _within each axis_ (if any). Don't pick a single winner across axes: that's the reranking the separation exists to prevent.

## Why two axes

A change can pass one axis and fail the other:

- Code that follows every standard but implements the wrong thing → **Standards pass, Spec fail.**
- Code that does exactly what the issue asked but breaks the project's conventions → **Spec pass, Standards fail.**

Reporting them separately stops one axis from masking the other.
