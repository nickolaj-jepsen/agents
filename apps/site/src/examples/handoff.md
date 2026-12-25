At the end of a conversation that settled a plan, you type:

```text
/handoff all but the dashboard
```

It checks the plan against the code, cuts it into items, and shows you the cut before it writes anything:

```text
1  Limit POST /orders, end to end     tracer, hard   blocked by: none
2  Limit the other write routes                      blocked by: 1
3  Count callers by API key           review         blocked by: 1
4  Turn the limit on in production    owner          blocked by: 2, 3

Item 1's check: pnpm test orders-limit → 1 passed. Now: no such test.
Not verified: how the staging gateway forwards the caller's address.

Is the cut right?
```

You correct it until it is.

**What you have after:** `.agents/store/plans/orders-rate-limit/HANDOFF.md`, with your decisions, the items and a check for each. An agent that never saw the conversation builds it with [`/run-handoff`](../../../../skills/run-handoff/SKILL.md).
