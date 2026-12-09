---
featured: false
requires:
  - "Herdr, and its `hc` client on `PATH` (or named by `PI_HERDR_HC`)"
order: 14
---

When pi runs in a [Herdr](https://herdr.dev) terminal, this tells Herdr two things it cannot see
from the screen: which child agents pi has started, and what pi is asking you. Herdr's sidebar then
shows a row per child agent, and offers to answer pi's question without opening its terminal. There
is nothing to run, and outside Herdr it does nothing.

## Use

- **Child agents.** Each agent pi starts (with `pi-agents`) gets a read-only terminal under pi's
  own in Herdr: its name, its state, what it was asked to do, the model and folder it runs in, and
  when its state last changed. It takes no input and starts no model. It goes when the agent is
  closed, and all of them go when pi ends.
- **Questions.** While `ask_user_question` (the [questions](../questions/README.md) plugin) waits
  for you, the question and its options are on pi's terminal as a label. Herdr's sidebar reads it
  and answers a single-choice question with one key.
- `/herdr` says how many monitors are up and whether Herdr's core answers. `/herdr reconnect` asks
  the core again at once.

If the core stops answering, pi carries on: the bridge says so once, retries every five seconds and
brings the monitors back by itself.

### From a checkout

This plugin is private and unreleased, so the published plugins don't include it. Build it and load
it in a new interactive session, inside a Herdr terminal:

```bash
pnpm turbo run build --filter=@nickolaj-jepsen/herdr-bridge
pi -e ./plugins/herdr-bridge/dist/pi/index.ts
```

## How it works

The bridge starts only when `HC_TERMINAL_ID` is set, which Herdr sets in every terminal it runs,
and only in an interactive session. It then checks that `hc --version` runs; in a container or
over ssh the marker can be inherited where no client is installed, and there it says so once and
stops.

Everything it tells Herdr is a label on a terminal, set with `hc label`. The keys, the shape of
the question and its caps are in [`@agents/herdr`](../../packages/runtime/herdr/README.md), the
package Herdr's UI reads them with, so the two ends cannot drift.

| What                   | How                                                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pi's pending question  | `fireproof.pi-ask` on pi's own terminal: the front `ask_user_question` call as JSON, emptied when it is answered, at start (a pi that died left one) and at shutdown.        |
| A child agent          | `hc run --bg --rm --parent <pi's terminal>` of the monitor program, labelled with the agent's id, name and state. A label changes when the state does; nothing is restarted. |
| What the monitor shows | A small JSON file per agent in a private temporary folder, rewritten by rename. The monitor polls it and redraws; it ends when pi's process is gone.                         |

The child agents come from `pi-agents:state`, the snapshots the `pi-agents` package publishes on
pi's event bus (`src/lib/agents.ts` reads them; nothing of that package is imported). What an agent
was asked, and its model and folder, are taken from the `agent_spawn` calls and receipts in the
session, never from the agents' own store.

A monitor is this bridge's to end only while it carries the bridge's own owner label and has pi's
terminal as its parent: an address left from an earlier core is not permission to kill what is
there now. Every five seconds the bridge lists what it owns, adopts a monitor whose start reply was
lost, and ends one whose agent is gone.

Text from a model reaches a terminal and a label only after its control characters, escape
sequences and bidi overrides are replaced, and cut to a bound.

## Limits

- pi only, and not loaded in subagents.
- Herdr's sidebar shows the rows and the Answer control only with the mods of
  [`apps/herdr-ui`](../../apps/herdr-ui/README.md); stock Herdr shows the monitors as plain child
  terminals.
- A question with several parts, or a multi-select one, is not answered from the sidebar: it jumps
  to pi's terminal.

## Develop

```bash
pnpm turbo run test --filter=@nickolaj-jepsen/herdr-bridge   # the specs: no real hc runs
pnpm turbo run e2e --filter=@nickolaj-jepsen/herdr-bridge    # the built extension in a real pi, over a stand-in hc
```

`src/pi/monitor.program.mjs` is the monitor. The build bundles it alone to
`dist/pi/monitor.program.mjs`, beside the extension, which starts it with node by that path
(`src/pi/monitor-path.ts`).
