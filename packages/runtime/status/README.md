# @agents/status

The status line both harnesses draw: what a session's readings are called, how a label is cleaned,
how a checkout's git state reads, and the order in which a narrow row gives its words away. The hosts'
adapters collect their own data and paint their own way — pi's footer with pi's theme and its
clicks, a Claude mod's hint row with the kit's painter, Claude's native status line with the
terminal's own colours and no controls at all — so this package is the words and the rules, not a UI
any host is pushed through.

```ts
import { layoutFooter, type FooterInput } from "@agents/status/footer.ts";
import { branchPart, detectOperation, parseStatus, type GitFiles } from "@agents/status/git.ts";
import { contextPart, effortPart } from "@agents/status/readings.ts";
import { folderName, formatCost, sanitizeLabel, splitPath } from "@agents/status/format.ts";
import { modelAlias } from "@agents/status/model-names.ts";
import { planParts, readPlanConfig } from "@agents/status/plan.ts";
```

| Module           | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `line.ts`        | A row's vocabulary: `Part` (one thing a row says, with how it is painted and what a click does), `Region` (where a control sits), and the measuring and hit-testing over them.                                                                                                                                                                                                                                                                                                                                                                                |
| `footer.ts`      | `layoutFooter(width, input, hovered?, inset?)`: the left zone and the right one, the checkout before git, and the ladder in which parts give way. Regions come back for a host that has clicks.                                                                                                                                                                                                                                                                                                                                                               |
| `format.ts`      | `sanitizeLabel` (terminal sequences and every C0, DEL and C1 control out), `oneLine`, `formatTokens`, `formatCost`, `formatAge`, `splitPath` and `shortPath` (a path's segments cleaned for a row — display only), and `folderName`, the name a folder really has, for comparing it with a branch.                                                                                                                                                                                                                                                            |
| `model-names.ts` | The provider and model names as a narrow row reads them (`DeepSeek V4.1 Flash` → `DS V4.1 Flash`).                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `git.ts`         | `parseStatus` over `git status --porcelain=v2 --branch`, `branchPart` (the glyph, the name, the dirty mark, a pull request, an operation, conflicts, upstream arrows), and `detectOperation(files, gitDir)` — what git is in the middle of, read through the host's own `exists`/`read`. Running `git`, the timeout and the filesystem are the host adapter's (`plugins/footer/src/pi/git.ts` for pi, `apps/claude-footer/src/git.ts` for the native command).                                                                                                |
| `readings.ts`    | The context reading (its share, its window, the two thresholds that leave the neutral colour) and the effort chip.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `plan.ts`        | The words a machine adds to a line and nothing else: `readPlanConfig` / `parsePlanConfig` (a `profile` badge, a `fast` word, the fill at which a plan's rate-limit window warrants a warning), and `planParts`, which turns those and a host's own `fast` and five-hour/weekly readings into the badge a row leads with, the status word and the alarms. One document for both Claude adapters, so a machine's file says the same thing to the mod and to the native status line; a host with no reading for a word leaves it out however the document reads. |

The ladder is one list for both hosts, and the reason the two lines agree at 70 columns: the model
and the checkout it is working in come last, so a narrow terminal keeps what the line is for. Its
steps are the row's own, in the order they are given up:

```
provider short · statuses · speed · cost · the window · effort · provider · model short ·
the road to the checkout · the branch's name (its glyph stays) · alarms · the model truncated ·
the branch's glyph · the checkout
```

`inset` is the row's own margin inside the width: pi's footer draws edge to edge and asks for two
cells, and Claude's native status line is indented two cells by Claude itself, so it asks for none.

A reading a host did not measure is absent, never a zero: `contextPart` takes `null` and
`undefined` alike and answers nothing, and a cost the host omitted has no part to draw. A host whose
frame can come before it knows which model answers passes no `model` at all — it is the one required
part that is optional — and the row draws the words it has rather than a placeholder.

```bash
pnpm turbo run test --filter=@agents/status   # the specs
```

`plugins/footer` (pi's footer and Claude's hint row), `plugins/chrome` (pi's editor top border, which
draws the footer's readings there) and `apps/claude-footer` (Claude's native status line) are its
callers; a change to a word or to the ladder is felt by all of them, which is the point.
