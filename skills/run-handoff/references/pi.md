# pi

## Profiles

- `worker` builds an item or a repair. `reviewer` reads and reviews. The checks are yours to run, as background jobs.
- Name the profile on every spawn, since an agent otherwise runs on your own model. An explicit `model` on a spawn overrides the profile's. An unavailable model fails the spawn, and a profile whose model doesn't resolve isn't offered. If a custom profile (`worker`, `reviewer`, `expert`) isn't offered in this setup, spawn with the default subagent configuration and pick the closest available cheap or strong model explicitly.
- Every item starts on a `worker`, `hard` ones included, or is built by you. Every review runs on `reviewer`, except the final one.
- **Escalation,** when an item's one repair is still red: answer the narrow question yourself and brief a fresh `worker` with `model: "openai-codex/gpt-6.2-sol"` (if that model isn't available, fall back to the strongest non-expert coding model available, or go straight to `expert`). Still red: an `expert` gets the failing output, the diff and what was tried. Then split the item.
- **Final review:** one `expert` reads the whole diff, briefed as a read-only reviewer. The closure check after its fixes runs on `reviewer`.
- A run gets four experts in total, across items and sessions, and one of them is kept for the final review. Besides a failed escalation, one may settle a decision that is expensive to reverse. Say why before spawning, and reuse an expert already running with `agent_send`, which doesn't count. Count them in the conversation; when you can't tell how many were used, ask the owner.
- When a report names a different model from the one intended, use the cheap fallback once and record the downgrade in the ledger.

## Agents

- One `agent_spawn` call per item, with a single entry: the brief as `job`, the `profile`, a `name` (`i1`, `i2`) and the `cwd` of its worktree. Its report arrives on its own, as a message that starts a turn.
- Every job stands alone, because an agent can't see your conversation. Spawn one level deep, with `spawn` left off, so a job that needs splitting comes back as a report.
- `agent_send` continues an agent by name, and a finished one keeps its conversation. With `mode: "interrupt"` it stops the current work first. `agent_stop` ends the agent and leaves its shell processes to you.
- `agent_wait` with `names` and a short `timeout` is for a turn that has to combine results, and a result it returns doesn't arrive as a message as well. `agent_status` is for a turn that needs the state. To wait with no deadline running, end the turn.
- A profile's `maxTurns` caps its agent. A capped worker that returns nothing is a `PARTIAL`: read git for what it left.
- An agent belongs to the session that spawned it. After a session reset, recover from the branch and the ledger.
- Delegate bounded work: one item, one repair, one check run, one review. A task of a few tool calls stays yours.
- **Deadline alarm:** nothing here can wake you at a time: a `bg_run` task that ends starts no turn. So while a deadline runs, keep the turn open and wait with `agent_wait` on the names in flight, its `timeout` a few minutes and never past the deadline. It returns when all of them have answered or the time is up, with the results so far and who is still working. Handle what came back, then wait again. An item still working at its deadline is the alarm.
