# HANDOFF.md template

Rules and structure for writing `HANDOFF.md` in step 7 of [handoff](../SKILL.md).

## Rules

- Self-contained: define each term where it first appears and restate what the conversation decided. Point at existing specs, ADRs and notes by path, with what matters in each.
- Outcomes, decisions and checks. An implementation step that matters is a decision; an unknown one is a probe or a spike.
- Name modules and symbols with repo-relative paths, and commands with their working directory. Line numbers drift within hours.
- Redact secrets, tokens and personal data, and name where to find them.
- Item IDs are stable: the builder may split 3 into 3a and 3b, and nothing is renumbered. Status lives in the builder's `PROGRESS.md`.
- Under about 300 lines. Findings too long to restate go in `notes/<area>.md` beside it, linked from the item that needs them.

## Template

```markdown
# <Title>: handoff

## Goal

<One paragraph: what exists when this is done, and why it matters.>

**Done when:** <the final checks: each command, its working directory and expected result>

## Scope

In: … Out: …

## Context

<Repo, base branch and the commit this was written against; a plan across repositories gives each its own paragraph, and each item a `Repo:` line. What a fresh worktree needs before its tests run. Build, test and run commands with their working directory and measured duration, or "unverified". Known-red baseline. Terms.>
Concurrency: <workers at once (default 3) and what limits it: suites, ports, devices, disk per worktree.>
Deadline: <minutes a worker gets for one item (default 60), and any item known to need longer.>
Skills: <skills the builder and its workers load, and when.>

## Owner decisions

Stated by the owner. The builder keeps to these; when evidence shows one is wrong it parks the items that depend on it and says so.

- U1 <decision>. Why: <reason>. Instead of: <rejected alternative, if one was weighed>.

## Defaults

Accepted recommendations and implementation calls. The builder changes one when evidence shows it's wrong, and logs it.

- D1 <decision>. Why: <reason>.

## Interfaces

<Only what two items or outside callers depend on. Each is `proven` (name the code and test) or `proposed`.>

## Items

### 1 <title> (tracer, hard)

- Blocked by: none
- Outcome: <1–3 sentences of behaviour>
- Check: `cd <dir> && <cmd>` → <expected>. Now: <fails with … | written first by this item>.
- Notes: notes/<area>.md (if needed)

### 2 <title> (review)

- Blocked by: 1
- Outcome: …
- Check: …

### 3 <title> (owner)

- Blocked by: 1
- Needs: <the person, device or decision, and what can be built and checked without it>
- Outcome: …
- Check: …

### S1 <question> (spike, timebox <n>)

- Blocked by: 1
- Changes: <which result changes which items, and how>

## Later

- <One line each: the outcome, and what must be known before it can be cut.>

## Risks

- <Failure class> → covered by item <n>'s check.
- <Untrusted input> must not reach <secret or resource> → attacked by item <n>'s check.

## Rules for this project

<What holds beyond the generic loop: services to leave alone, files and devices workers keep off (the owner's desktop session included), what the builder may land or run without asking.>

## Gotchas

<Verified facts that will bite.>

## Open questions

<Only what can't be answered before the build: what will answer each one, and how to proceed meanwhile.>
```
