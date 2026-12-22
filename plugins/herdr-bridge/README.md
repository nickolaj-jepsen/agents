---
featured: false
requires:
  - "Herdr, and its `hc` client on `PATH` (or named by `HERDR_HC`)"
  - "The mods of [`apps/herdr-ui`](../../apps/herdr-ui/README.md), for the Answer control and the subagent rows"
order: 14
---

When Claude Code, pi, or Antigravity runs in a [Herdr](https://herdr.dev) terminal, this tells Herdr what it
cannot see from the screen: the question the agent is asking you, the subagents it has started, and
which session it is. Herdr's sidebar then offers to answer the question without opening the
terminal, and shows a row per subagent. There is nothing to run, and outside Herdr it does nothing.

## Use

- **Questions.** While Claude Code's `AskUserQuestion`, pi's `ask_user_question` (the
  [questions](../questions/README.md) plugin), or Antigravity's `ask_question` waits for you, the
  agent's row in the sidebar has an Answer control. A single-choice question is answered there with
  one key.
- **Subagents.** The agent's row counts its subagents, and how many failed. Click the count for a
  row each: its name, what it is doing or was asked to do, and its state. Hover one for its model
  and folder. They are Claude Code's subagents and teammates, in pi the agents `pi-agents` starts,
  and in Antigravity its child conversations.
- **Session.** Inside Herdr, `agents status` says which terminal each session is in, and
  `agents update <plugin> --session <terminal>` reloads the pi session there
  ([agents-updates](../../apps/agents-updates/README.md)).
- In pi, `/herdr` says how many subagents the sidebar shows and whether Herdr answers.
  `/herdr reconnect` retries at once what Herdr did not take, and tells it what has changed.

If Herdr stops answering, the agent carries on, and the sidebar catches up with the next thing the
bridge has to say. pi says so once and tries again every five seconds.

## How it works

The bridge starts only when `HC_TERMINAL_ID` is set, which Herdr sets in every terminal it runs,
and only in an interactive terminal session. It then checks that `hc --version` runs: in a container
or over ssh the marker can be inherited where no client is installed, and there it stops. In Antigravity
each hook runs on its own: it checks for `HC_TERMINAL_ID` alone, and a label that can't be set is
dropped.

Everything it tells Herdr is a label on the agent's own terminal, set with `hc label`. It starts no
terminal and no process that stays. The keys, the values and their caps are in
[`@agents/herdr`](../../packages/runtime/herdr/README.md), the package Herdr's UI reads them with,
so the two ends cannot drift.

| Label             | Claude Code                                                                                             | pi                                                                                                                          | Antigravity                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `agents.ask`      | The `AskUserQuestion` call, from its start until it returns.                                            | The `ask_user_question` call, the same way.                                                                                 | The `ask_question` call, from `PreToolUse` until `PostToolUse` or `Stop`.                                                  |
| `agents.children` | `$.agent.list()`, read when an agent or a turn starts or ends, and every three seconds while one works. | The `pi-agents:state` snapshots, with the task, model and folder from the session's `agent_spawn` calls and their receipts. | Child conversations from `ConversationService`, with a local `scratch/.herdr-children.json` fallback tracked across hooks. |
| `agents.session`  | The session's id, and the next one's after `/clear` or `/resume`.                                       | The session's id.                                                                                                           | The conversation id on `SessionStart` and resumed `PreInvocation` turns.                                                   |

All are emptied when the session ends, and again when one starts, since an agent that was killed
leaves its own behind. Antigravity has no hook for the end of a session: there `Stop` empties the
question, and the other labels stay until the next session starts. Nothing of `pi-agents` is imported.

Text from a model reaches a label only after its control characters, escape sequences and bidi
overrides are replaced, and cut to a bound.

## Limits

- The Answer control and the subagent rows need the mods of
  [`apps/herdr-ui`](../../apps/herdr-ui/README.md); stock Herdr shows neither.
- A question with several parts, or a multi-select one, is not answered from the sidebar: Answer
  jumps to the terminal.
- A permission prompt is shown in the sidebar and never answered there.
- At most 24 subagents are listed; the count says how many there are.
- In Claude Code, only the terminal: not the desktop app or an editor.

## Develop

```bash
pnpm turbo run test --filter=@nickolaj-jepsen/herdr-bridge          # the specs: no real hc runs
pnpm turbo run test:claude --filter=@nickolaj-jepsen/herdr-bridge   # the Claude half in Claude Code's own test runner
pnpm turbo run e2e --filter=@nickolaj-jepsen/herdr-bridge           # both built halves in real sessions, over a stand-in hc
```

`src/claude.ts` and `src/pi.ts` say when something is told; `src/lib/` and `@agents/herdr` say what.
