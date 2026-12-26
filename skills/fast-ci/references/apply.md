# After approval

Steps 5 to 7 of [fast-ci](../SKILL.md), for the levers approved in step 4 (or the **safe** findings when the owner cannot be asked).

## 5. Apply and prove

- One lever per commit, safest first. After each local change, take the same three numbers again.
- For CI changes, ask before the push that proves them, and use a branch. A cache change takes two runs: the first fills it and the second shows the hit. Read both with `ci_history.py --branch <branch> --workflow <name>`: without `--workflow` it leaves out a workflow with fewer than three runs.
- **Prove the gate still goes red.** After a change to a cache, a selection, the job layout or the required checks, break one thing on the branch for each check that moved (a failing test, a lint error, a type error), watch that check fail, and revert. A faster green from a check that never ran is the worst outcome this skill can produce.
- A check that newly fails means the change was wrong or uncovered a real failure: report it. `continue-on-error`, `|| true`, a blanket retry or a dropped check is the owner's decision, never a fix.

Done when every applied change has its before and after measured the same way, or is named as waiting on a CI run.

## 6. Leave a ceiling

A fast pipeline with no ceiling slows again a few seconds at a time.

- Give every CI job a timeout near twice its cold time, so a hang or a creep becomes a failure in minutes. The default on most providers is hours.
- Where the test suite itself is the cost and has no budget, record a `prune-tests <path>` follow-up in the report so the owner can add a suite budget.
- Offer one or two lines for the agent instruction file that name the command for each loop (what to run while working, what before a hand-back). Write them only on a yes. A doc that describes a command this run changed is part of that change and is updated with it.
- Put the numbers and the exact command that produced them in the report and the commit message, so the next slowdown is compared with them and not argued about.

## 7. Report

Commit by the repository's conventions, one lever per commit, staging only the files this run edited. Never push without the owner's say. `no commit` leaves the edits in the working tree.

The report opens with the scope and how it was measured, then gives:

- before and after per loop: usual wait, cold wait, time to red;
- each change with its saving and how it was priced;
- what is unproven until CI runs, and what to read from the first two runs;
- the proof that each moved check still fails;
- any slow test areas left as `prune-tests <path>` follow-ups (with their measured seconds);
- what was not done: the owner's calls still open, loops unmeasured, anything estimated.
