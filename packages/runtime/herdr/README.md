# @agents/herdr

What pi tells Herdr through terminal labels, written once for both ends. `plugins/herdr-bridge` writes the labels from inside pi (`hc label <terminal> <key>=<value>`), and the mods of `apps/herdr-ui` read them off `terminal.labels`. Neither imports the other, so a change to a key, a version or a cap is one edit here.

```ts
import { ASK, AGENT_STATE, MONITOR } from "@agents/herdr/labels.ts";
import { askValue, readAsk } from "@agents/herdr/ask.ts";
```

| File        | What it holds                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `labels.ts` | The label keys, the states a child agent can be in, and the longest name a label carries.                                                           |
| `ask.ts`    | pi's pending question as a label value: `askValue` writes it, `readAsk` reads it back, and both use the same version, caps and character sanitiser. |

## The labels

| Key                          | On                 | Value                                                                           |
| ---------------------------- | ------------------ | ------------------------------------------------------------------------------- |
| `fireproof.pi-ask`           | pi's own terminal  | The front `ask_user_question` call as JSON (below); empty when none is pending. |
| `fireproof.pi-agent-monitor` | a monitor terminal | `true`: the terminal follows one of pi's child agents and takes no input.       |
| `fireproof.pi-owner`         | a monitor terminal | The bridge instance that started it. Only that instance ends it.                |
| `fireproof.pi-session`       | a monitor terminal | The pi session it belongs to.                                                   |
| `fireproof.pi-agent-id`      | a monitor terminal | The child agent's id.                                                           |
| `fireproof.pi-agent-name`    | a monitor terminal | Its name, control characters removed, at most 160 characters.                   |
| `fireproof.pi-agent-state`   | a monitor terminal | `working`, `waiting`, `idle`, `failed`, `interrupted` or `skipped`.             |

The `fireproof.` prefix is where the bridge came from, the owner's NixOS configuration. It stays so a terminal labelled before the move still reads.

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

The writer keeps at most four questions of four options, cuts every string to its cap (`ASK_CAPS`) and turns control, format and separator characters into spaces. The reader takes version 1 alone and refuses a value over a cap, since the writer would not have made it, and one a letter cannot answer: a blank question, or fewer than two options. A label is something any program can set on its own terminal, so the reader's text is drawn as plain text and never decides which key is sent.

```bash
pnpm turbo run test --filter=@agents/herdr   # the specs, the round trip among them
```

It imports nothing. A lib may import it: the lint rule in `.oxlintrc.json` names it among the pure shared libraries.
