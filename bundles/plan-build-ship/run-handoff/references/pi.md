# pi

## Profiles

- `worker` builds an item or a repair. `reviewer` reads and reviews. The checks are yours to run, as background jobs.
- Name the profile on every spawn, since an agent otherwise runs on your own model. An explicit `model` on a spawn overrides the profile's. An unavailable model fails the spawn, and a profile whose model doesn't resolve isn't offered.
- You are the strong model. A `hard` item goes to a `worker` or is built by you, an escalation's narrow question is yours to answer, and every review runs on `reviewer`.
- `expert` is the last resort for a demonstrated hard blocker that needs independent reasoning. A run gets two in total, across items and sessions. State the blocker and why a cheap answer can't settle it, and reuse an expert already running with `agent_send`. Count them in the conversation; when you can't tell whether one was used, ask the owner.
- When a report names a different model from the one intended, use the cheap fallback once and record the downgrade in the ledger.

## Agents

- One `agent_spawn` call per item, with a single entry: the brief as `job`, the `profile`, a `name` (`i1`, `i2`) and the `cwd` of its worktree. Its report arrives on its own, as a message that starts a turn.
- Every job stands alone, because an agent can't see your conversation. Spawn one level deep, with `spawn` left off, so a job that needs splitting comes back as a report.
- `agent_send` continues an agent by name, and a finished one keeps its conversation. With `mode: "interrupt"` it stops the current work first. `agent_stop` ends the agent and leaves its shell processes to you.
- `agent_wait` with `names` and a short `timeout` is for a turn that has to combine results, and a result it returns doesn't arrive as a message as well. `agent_status` is for a turn that needs the state. To wait, end the turn.
- A profile's `maxTurns` caps its agent. A capped worker that returns nothing is a `PARTIAL`: read git for what it left.
- An agent belongs to the session that spawned it. After a session reset, recover from the branch and the ledger.
- Delegate bounded work: one item, one repair, one check run, one review. A task of a few tool calls stays yours.
- **Deadline alarm:** `bg_run` with `sleep <seconds>; echo "deadline <item>"`. Its exit starts a turn. Stop it when the item reports.
