You have a plan, or half of one, and type:

```text
/grill-me rate limiting for the orders API
```

It reads the code for what the code can answer, and asks you the rest in rounds. Each question comes with a recommendation:

```text
Q1. Where should the limit be enforced?

- A. In the app, per route.
- B. At the gateway, for every service.

Recommended: A. The routes differ: GET /orders is cheap,
POST /orders is not.

---

Q2. Should a limited caller get a 429 with a Retry-After header?

Recommended: yes. The sync worker already waits for Retry-After.
```

You answer `1a, 2 yes`, or argue. The next round asks what those answers opened up, such as what counts as one caller. When no question is left it asks whether you agree on the plan, and changes nothing before you say so.

**What you have after:** the settled plan, in the chat. [`handoff`](../../../../skills/handoff/SKILL.md) writes it to a file.
