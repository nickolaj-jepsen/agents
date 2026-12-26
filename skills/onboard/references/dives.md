# Dives and quiz

Loaded after Stage 6 when the user picks subsystems to dive into or asks for a quiz.

## Dives

Start the picked dives as soon as the user picks:

- Run one fresh subagent per pick, one at a time, so they don't collide on ports or database state. Background them if the harness can. Without a subagent tool, run them inline, in order.
- Each dive gets its own clone, `/tmp/onboard/<checkout path as a slug>/dive-<subsystem>/`.
- Each brief gives: the rules in `SKILL.md`, the overview's path, the commit, the checkout, its clone, the approved commands, this skill's `references/` and `scripts/` paths, the `mermaid` skill's path, the user's answer on what they'll use it for, and the report and evidence file it writes.
- A dive runs stages 4 and 5 for its subsystem and never asks the user. Commands it skips go in its report's commands table.
- After each dive, run the citation check on its report yourself, then tell the user in one line, with its path and how many skipped commands need the user.

## Quiz

If the user asks for a quiz:

- Write five questions that would expose whether someone understood this, at least two answered by running something if the project ran, with the answers kept out of the file.
- Grade answers as they arrive and record the results; misses become open questions.
