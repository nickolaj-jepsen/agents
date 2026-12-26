# PROGRESS.md template

Create `PROGRESS.md` on the first run using this template, with the plan's Open questions under "For the owner". Rewrite it rather than appending, keep it under about 150 lines, and take every timestamp from `date`.

Status is one of `todo`, `in flight`, `done`, `parked`.

```markdown
# Progress: <slug>

## Now

<Integration worktree, branch, base and tip. In flight: item, worker, branch or worktree, dispatched at, deadline. Uncommitted paths to keep. The next action.>

## Items

| ID | Status | Commits | Check command, exit and log | Built by (model) | Findings and next action |

## Rulings

<Dated, one line each: what was decided, why, and what it costs if wrong.>

## For the owner

<Dated, with an ID (Q1…): what is needed, the evidence, the options and your pick, what was done meanwhile, and the answer once there is one.>

## Surprises

## Retro

<Written when the run ends: what the plan got wrong or left out; which items needed a repair, an escalation or parking, and why; what the run cost in wall-clock and models.>
```
