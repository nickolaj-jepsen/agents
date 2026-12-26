---
name: prune-docs
description: Cut overgrown repository docs back to what readers use and consolidate lasting project decisions.
disable-model-invocation: true
argument-hint: "[audit|refresh|decisions] [path] [instruction]"
metadata:
  version: 0.2.1
  uses: [prune-comments]
  summary: "Audits overgrown docs, reviews what can go, and consolidates owner-approved project direction."
  category: clean-up
---

# Prune docs

The burden of proof is on keeping. A passage stays when a named reader needs it for a named task; the rest goes, accurate prose included, because every page left standing is read by each agent sent to it and edited by each change that touches what it describes.

- `refresh`, the mode when none is given, runs every step.
- `audit` stops after step 4, at the proposal.
- `decisions` follows [the decision review](references/decisions.md) alone.
- A path limits the review; the repository is the default scope.
- Anything else in the arguments is the owner's instruction for this run (`no commit`, `keep the API guide`), and it overrides the defaults in this file.

## 1. Establish the readers

A reader is someone the evidence shows reading. Check releases, downstream imports, installable artifacts, support commitments, linked examples and machine readers (docs tests, CLI help, skill generators, site navigation, a prompt or workflow that names a page). A private prototype can have a real downstream consumer. Documentation density says nothing about an API's stability.

The owner reads the pages they say they open. An agent working in the repository reads the source: it needs entry points and traps, and takes the rest from code. When the evidence shows nobody beyond the owner and their agents, ask the owner, before auditing, which pages they open and for what. That answer sets the size of the cut.

Done when each reader is named with the evidence for them, or the owner has answered.

## 2. Inventory

- List tracked docs, examples, plans, package READMEs, agent entry files and source comments that function as pages. Start from `git ls-files` filtered to prose, so a page in an unexpected folder (a skill's reference, an example's notes) is listed too.
- Include untracked work when relevant, and identify its owner before proposing its deletion.
- Exclude dependencies and generated output; find the source of generated pages.
- Look for policies that regenerate the mess: a required page per package, a fixed feature template, or a rule to record every design reason.

Done when every tracked prose file is in the inventory or excluded with its reason.

## 3. Build the case for keeping

Start with an empty outline in scratch. Fill it from actual reader tasks and verified obligations, with the existing tree as source material. For every proposed keep, name the reader, the task, and what becomes impossible or materially harder if the passage goes. Propose the rest for deletion. Accuracy, effort spent writing, and a hypothetical future reader do not establish a use. Group uncertain high-cost losses for review.

Read the material before judging it:

- For each survivor, identify the specific material its reader needs after repeated instructions and decision history are removed, and put it where the reader will use it.
- A required path, metadata field or executable instruction protects that part of the file. Judge the surrounding prose separately.
- An agent reading a shipped manual is a reader too. For a first-party reference, name the specific lookup, procedure or instruction its caller would lose, and compare it with the caller and available upstream help before keeping it. A directory-wide label such as “shipped reference” leaves those pages unreviewed.
- A page the code contradicts goes to the owner as a question of which one is intended.
- Capture decision statements before editing, using [the decision review](references/decisions.md).

Done when every inventoried page has been read whole and has a disposition in scratch. A page judged from its headings is unread.

## 4. Owner review

Show the proposed reader paths, groups to delete wholesale, details worth salvaging, and consequential exceptions, with similar findings grouped. Say how many of the inventoried pages were read, and name any that were not.

- Lead with the furthest cut the readers support, and say what a gentler one would restore. When the cut is offered as choices, the furthest is one of them, with the losses it adds.
- If a parser, test or template requires a bad convention, trace the lookup or behavior it serves. Propose the smallest tooling change that preserves that outcome and releases the constraint, with its scope and verification.
- Put one real before-and-after passage in the review itself: the one where the owner's judgment about what earns its place would most affect the rest of the cut. Show what disappears, what remains and where the reader will find it. An audit includes this sample when it proposes a rewrite. Keep the sample in scratch or chat until approved.
- Present the decision shortlist separately, including an empty one.

Ask once about the cut, tooling changes, editorial direction and exact decision entries where relevant. An audit ends here. Once the owner approves a refresh, carry the agreed groups through without page-by-page approvals.

## 5. Apply the agreed cut

Record the current `HEAD` SHA (`git rev-parse HEAD`) before making any edit, so step 7 reports the exact commit to restore from.

1. Apply [the decision review](references/decisions.md) first, writing the approved entries from step 3's captured passages before deleting any source pages.
2. Delete the approved pages and documentation-sized comments. Salvage identified contracts, traps or examples at their point of use. Remove obsolete links and authoring rules. Preserve source directives, legal notices, public contracts and live plans.
3. Apply agreed parser, generator or test changes alongside their input docs, and verify the consumer through its normal entry point.
4. Read [prune-comments](../prune-comments/SKILL.md) and apply it to the ordinary source comments in scope with `no commit` (at its `hard` bar when the owner and their agents are the only readers), so all edits follow this pass's commit policy.
5. Reorganize and rewrite the survivors: trace the agreed reader tasks from the landing page, write the needed procedure, lookup or explanation and verify it. A personal utility may finish with one README. A published SDK may need a map, a runnable first use and installed reference.

Done when every approved group is gone or rewritten and nothing outside the approval changed.

## 6. Verify as the reader

- Compare the finished pages with the approved cuts. Inspect the weakest surviving page in each group. For each promised rewrite, check that the agreed material is gone.
- Try each original task from the entry point the reader will have after the cut, using only the instructions, links and tools available to that reader. If a step depends on something you learned during the audit, supply the missing detail where the reader needs it and retry.
- Check links and anchors, packaged entry points, checked examples and comment-sensitive behavior. Run the project's applicable checks.

Done when each agreed reader task reaches its outcome from that entry point, or the report names the last step verified.

## 7. Report

Commit the verified cut by the repository's conventions, staging only the files this pass edited. Never push. `no commit` leaves the edits in the working tree.

Report what disappeared, the pre-cut `HEAD` commit recorded in step 5 to restore it from, the commits made (or `review: git diff` under `no commit`), what readers can still do, what was unverified and the location of the temporary decision inventory. Keep the audit outside the repository's permanent docs.
