---
tagline: "`bg_run` and `bg_wait`: shell commands that outlive the tool call and never wake the agent."
featured: false
order: 11
---

A build, a test suite or a dev server lasts longer than a tool call should. With `bg`, the agent
starts it detached with `bg_run`, gets control back at once, and collects the result when it wants
it. A task that finishes starts no turn: a build that ends twenty minutes later cannot make the
agent do anything.

## Use

You don't call the tools; the agent does. Ask it to run something in the background.

| Tool        | What it does                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `bg_run`    | Start `bash -c <command>` in the cwd of the turn, and return its id and log path. Optionally end it after `timeoutSeconds`.                    |
| `bg_wait`   | Wait for one task to end, and return its exit code and the last 40 lines of its log. It waits 30 s, then hands the task back as still running. |
| `bg_status` | List this session's tasks, or take one id for its state and log tail.                                                                          |
| `bg_stop`   | End one: SIGTERM to its process group, then SIGKILL if it has not gone after 5 s.                                                              |

Subagents get the tools too, with tasks of their own.

When a task ends, one message says so in the transcript: at once if the session is idle, or when the
current turn ends. The agent asks for the result with `bg_wait`. Because that waits 30 seconds and
then hands the task back as still running, a hung build costs one call and no stuck turn: the agent
calls it again, or `bg_status`, to look later.

`bg_run`'s `timeoutSeconds` ends a task the way `bg_stop` does, for a dev server that should not
outlive its use.

## Limits

- pi only.
- A session owns its tasks, and its end takes them with it: quitting, `/new`, `/reload` or a
  worktree move stops every task.
- A task's output goes to its log file, never through the agent's context. The tools read back at
  most the last 40 lines, or 4 KB, of it.

## How it works

### Nothing wakes the agent

The message a finished task sends is a custom message with `triggerTurn: false` and no `deliverAs`,
which pi stores and draws: idle, it lands in the transcript at once; mid-turn, it is appended when
the current turn ends. Either way no run is started for it.

`bg_wait`'s own abort signal cancels the wait alone. The process keeps running, and the agent can
come back to it.

### Logs and stopping

Each session gets a private folder, `pi-bg-<session-id>-<random>/` under the temp dir (`$TMPDIR`,
`/tmp` by default), made on its first task with mode 0700; task `#1` writes `1.log` there. The
folder outlives the session, so a transcript's log path still opens after it. Each load of the
extension gets a fresh folder and numbers its tasks from `#1`, so a reloaded or resumed session
never writes over a log an earlier transcript points at.

`bg_stop` signals a task's process group, which the task leads: its shell and everything the shell
started. The pid is always one this session spawned. Nothing signals a number the model typed. A
task that ignores SIGTERM is killed after 5 seconds, and asking again kills at once.

### What the end of a session does

Quitting, `/new`, `/reload` or a worktree move sends SIGTERM to every task and cancels their kill
timers and waits. pi waits for that handler, so the shutdown then waits a second for the tasks to
go, sends SIGKILL to whatever is left, and gives the kill a quarter of a second more. `/reload` and
a quit therefore cannot orphan a task that ignores SIGTERM. The exits that follow reach nothing: a
session that replaces it starts from `#1` with an empty list, and its completion messages never
stand in for the old one's.

### Follow the tasks from another package

Every change is published on pi's shared event bus as one complete snapshot, so a package can follow
this session's tasks without importing this one (Herdr's child terminals do):

- `bg:state`, the snapshot, on every change and once at session start.
- `bg:state:request`, answered with the current snapshot; the payload is ignored. A listener
  attached after startup asks once instead of waiting for a change.

```ts
{
  protocol: 1,
  sessionId: string,          // the session that owns the tasks
  instanceId: string,         // one per extension load; sequence numbers restart with it
  sequence: number,           // 1, 2, 3… within an instance
  type: "snapshot" | "stopped",
  tasks: [{
    id: number, name: string,
    pid: number | null,       // the leader of the task's process group
    path: string,             // its log file, absolute
    cwd: string, command: string,
    state: "running" | "stopping" | "exited" | "failed",
    code: number | null,      // after an exit; null after a signal
    signal: string | null,    // the signal that ended it, else null
    startedAt: number, finishedAt: number | null,
  }],
}
```

A snapshot replaces the previous one: a task that is gone is absent. A finished task stays in the
list with its exit code until the session ends, which publishes `type: "stopped"` with no tasks.
`running` and `stopping` mean the process group may still be alive; `failed` means it never started
and has no pid. Everything but the numbers is text this package did not author: `name`, `command`,
`cwd` and `path` come from the model, so a consumer that draws them should sanitize them.
