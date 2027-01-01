# Reviews

- By default: the tracer, each `review` item before its dependents start, and the whole branch against its base at the end. A plan of one item is reviewed once, at the end. Add a security review after any item that touches a boundary in the plan's Risks, and at the end.
- Each review is one reviewer. A second one on the same diff is only ever the security review, or the area readers of a large final review.
- A reviewer is a fresh, read-only subagent. Give it the exact diff range, the plan's path and the item IDs the diff covers, and for a review before the end, which items are still unbuilt. It gets the diff, never the workers' reports.
- Ask it for defects, checks that pass without proving the outcome, added tests that cannot fail or that repeat another, scope drift, uncovered Risks, and owner decisions with no reachable path yet. The security reviewer gets only the boundaries and the diff, and is asked for a path by which untrusted input crosses one.
- One round each. You confirm a finding by reading the code it names. One fresh worker fixes the confirmed defects in one pass, and a closure check ends the review: a fresh cheap reviewer reads only the fix diff against those findings. Notes that block nothing go in the final report for the owner to pick from. Fresh reviewers on a small diff keep finding new edge cases, so a second full review is only for fixes that changed the design.
- A capped or missing report is not approval.
- Above about 3,000 changed lines, cheap readers can cover areas separately for the final review. One strong reviewer still reads the whole diff and owns what crosses areas.
