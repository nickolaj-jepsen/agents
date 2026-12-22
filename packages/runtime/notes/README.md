# @agents/notes

What a repository's notes store is and the steps taken over it: the link from a checkout to its store, the walk, the shelf it is listed as, a note's text, and the hand-off to an app. `plugins/notes` draws it in Claude Code and pi, and the Notes tab of `apps/herdr-ui` in Herdr; all three run these steps, so the safeguards are written once.

```ts
import type { Host } from "@agents/host/contract.ts";
import { createLinks, ensureAt, loadGroups, readBody } from "@agents/notes/gather.ts";
import { age, notesOf, shelve } from "@agents/notes/shelf.ts";
```

| File        | What it holds                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------ |
| `store.ts`  | The shell script that links `.agents/store` to the repository's store, its arguments, and what its output means.         |
| `walk.ts`   | The walk over a store's folders, with its bounds.                                                                        |
| `shelf.ts`  | The walked entries as groups of notes, their ages, and where the harness keeps its own memory.                           |
| `hand.ts`   | Which app a note is handed to, and when it is too large to read in place.                                                |
| `gather.ts` | The steps in order over a `Host`: link, walk, read, hand off. `Place` and `Body` are what a caller shows of the outcome. |
| `clean.ts`  | A string from a file or a command as text that is safe to draw.                                                          |

Everything here is pure: `Host`, the contract of `@agents/host` (`packages/runtime/host/src/contract.ts`), is the whole seam, and each user supplies its own — the mod engine (`engineHost`), node (`nodeHost`), or Herdr's `exec` (`apps/herdr-ui/src/mods/notes/host.js`, held to the contract by `notes-host.spec.ts`). `plugins/notes/src/lib/gather.spec.ts` runs the steps over pi's node host against real repositories; the other specs sit beside their files.

```bash
pnpm turbo run test --filter=@agents/notes   # the specs
```

It imports `@agents/launch` for the table of apps and `@agents/host`'s contract (`contract.ts`, never an adapter), and nothing else. A lib may import it: the lint rule in `oxlint.config.ts` names it among the pure shared libraries.
