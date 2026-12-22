# @agents/herdr

What an agent tells Herdr through terminal labels, written once for both ends. `plugins/herdr-bridge` writes the labels from inside Claude Code, pi and Antigravity (`hc label <terminal> <key>=<value>`), and the mods of `apps/herdr-ui` read them off `terminal.labels`. Neither imports the other, so a change to a key, a version or a cap is one edit here. `apps/agents-updates` runs without dependencies and reads the session label with a copy of its own (`src/terminals.ts`): change that with `session.ts`.

```ts
import { ASK, CHILDREN, SESSION } from "@agents/herdr/labels.ts";
import { askValue, readAsk } from "@agents/herdr/ask.ts";
import { childrenValue, readChildren } from "@agents/herdr/children.ts";
```

| File          | What it holds                                                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `labels.ts`   | The label keys, the states a subagent can be in, and the longest name a label carries.                                             |
| `ask.ts`      | The pending question: `askValue` writes it, `readAsk` reads it, and `answerKeys` is the key each app picks an option with.         |
| `children.ts` | The agent's subagents: `childrenValue` writes the list, `readChildren` reads it.                                                   |
| `session.ts`  | The harness session in the terminal: `sessionValue` writes it, `readSession` reads it.                                             |
| `text.ts`     | What they share: control, format and separator characters turned into spaces, strings cut to a cap, and a value parsed or refused. |

## The labels

All are on the agent's own terminal, and empty when there is nothing to say.

| Key               | Value                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------- |
| `agents.ask`      | The question at the front, as JSON (below).                                           |
| `agents.children` | The subagents, as JSON (below): the whole list, replaced when anything in it changes. |
| `agents.session`  | `{"v":1,"app":"pi","id":"<session id>"}`.                                             |

An older pi bridge wrote the question to `fireproof.pi-ask`. The reader still takes it from there when `agents.ask` is empty, and the bridge clears both.

A permission prompt has no label: Claude Code reports what it asks to the terminal itself.

## The question

```json
{
  "v": 1,
  "id": "<tool call id>",
  "questions": [
    {
      "header": "…",
      "question": "…",
      "multi": false,
      "options": [{ "label": "…", "description": "…" }]
    }
  ]
}
```

The writer keeps at most four questions of four options, cuts every string to its cap (`ASK_CAPS`) and turns control, format and separator characters into spaces. The reader takes version 1 alone and refuses a value over a cap, since the writer would not have made it, and one a key cannot answer: a blank question, or fewer than two options. A label is something any program can set on its own terminal, so the reader's text is drawn as plain text and never decides which key is sent.

## The subagents

```json
{
  "v": 1,
  "app": "claude-code",
  "children": [
    {
      "id": "…",
      "name": "scout",
      "state": "working",
      "task": "…",
      "doing": "…",
      "model": "…",
      "cwd": "…",
      "since": 1765800000000
    }
  ],
  "more": 0
}
```

`state` is `working`, `waiting`, `idle`, `failed`, `interrupted` or `skipped`. A value holds at most 24 children, and `more` counts the rest. `app` is the app that wrote it, as it reports itself to Herdr: a reader takes the value only while the terminal reports that app, so what a killed agent left is not read under the program that follows it.

```bash
pnpm turbo run test --filter=@agents/herdr   # the specs, the round trips among them
```

It imports nothing. A lib may import it: the lint rule in `oxlint.config.ts` names it among the pure shared libraries.
