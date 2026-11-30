# Claude Code

## Models

- **Cheap, `sonnet`:** routine items, repairs, the security review, and the reviews of the tracer and of `review` items.
- **Strong, `opus`:** `hard` items, escalations and the final review. An escalation's narrow question goes to a read-only `opus` subagent.
- Name the model on every spawn, since a subagent otherwise inherits yours, and record in the ledger what actually ran.

## Workers

- The Agent tool runs a subagent in the background and notifies you when it finishes. Its final message is the report.
- Spawn workers without a `name`. With agent teams on, a named one runs as a teammate and wakes you with an idle notice every time it pauses. An idle notice or a status ping is not a report: end the turn.
- Continue a worker with a message to its agent ID. It reads messages only between its own tool calls, so to stop work now, stop the task and then its processes.
- **Deadline alarm:** a background Bash command, `sleep <seconds>; echo "deadline <item>"`. Its exit notifies you. Stop it when the item reports.
