---
tagline: "`exa_search` and `exa_fetch` tools over Exa."
featured: false
requires:
  - "An Exa key in the file `PI_EXA_KEY_FILE` names"
order: 10
---

Gives the agent the web through [Exa](https://exa.ai): a search that returns the passages that answer
a question, and a reader for pages it already has the address of. Before starting pi, point it at a
file that holds your key:

```bash
export PI_EXA_KEY_FILE=/path/to/exa-key  # use an existing key file
pi                                     # start the session with the tools
```

## Use

You don't call the tools; the agent does, when a question needs something outside the repository.

| Tool         | What the agent gets                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| `exa_search` | The pages that answer a query, as excerpts, page text or a summary. It can keep to named domains or to a date. |
| `exa_fetch`  | The body of pages it has URLs for, including pages that need JavaScript to render.                             |

Subagents get both tools. What Exa charges for a call is counted in pi's session total.

## Limits

- pi only.
- Both tools fail when `PI_EXA_KEY_FILE` is unset, or the file is unreadable or empty.
- A call is capped to a share of the model's context, split across its results or pages, so a long
  page comes back cut. The result names the pages that were.
