# After approval

Steps 5 to 8 of [prune-tests](../SKILL.md), for the cut the owner approved in step 4.

## 5. Apply

Structure first, then the deletions and merges, area by area, running that area's tests after each. A test that newly fails means the edit was wrong: revert the edit. Getting to green by weakening a test is never the fix (see "Weakening is not a fix" in [prune-churn's test reference](../../prune-churn/references/tests.md)).

## 6. Check under load

Where several agents work, a loaded machine is the normal case.

- Run the suite twice at the same time. A test that fails only then is load-flaky.
- Run each new or rewritten test file ten times in shuffled order.
- Fix the cause, in the form [the runner reference](runners.md) gives for the runner: a wait on real time becomes a wait on a condition or a fake clock, a fixed port becomes port 0, a shared temporary path becomes one per test, and workers are capped so two suites fit on the machine. A retry or a raised timeout hides the cause.
- A cause in the production code is reported with its evidence.

Done when two runs at once pass, or the report names each test that still fails under load and why.

## 7. Leave a ceiling

A cut with no ceiling grows back within weeks, because a limit per test does not limit their number.

- Put the approved budget in the gate: the suite's CPU seconds and its test count, each with about a quarter of headroom over the new numbers. CPU seconds, because wall time on a busy machine would make the budget the flaky test. Keep both numbers in one tracked file, and have the failure message say that raising them is its own commit with a reason. Use the repository's existing check script or reporter and add no dependency.
- If approved in step 4 and the repository has no command that runs only what a change affects, add one and name it where agents are told how to test.
- Offer one line for the agent instruction file that would stop the habit behind most of the cut. Write it only on a yes.

## 8. Verify and report

Run the formatter, then the whole suite once, uncached, then the type check and lint. Commit by the repository's conventions, structure apart from deletions apart from the budget, staging only the files this run edited. Never push. `no commit` leaves the edits in the working tree.

The report opens with the scope and how it was measured, then gives:

- before and after: wall seconds, CPU seconds, tests, test lines;
- each structure change with its saving, and each deleted or merged group with its evidence;
- the load check's result, and the budget with the file it lives in;
- what was not done: areas unread, promises waiting on the owner, tests still flaky, anything unverified.

Suggest running `prune-churn <same scope>` when brittle tests remain in areas this run did not work.
