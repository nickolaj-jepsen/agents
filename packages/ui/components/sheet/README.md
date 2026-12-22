# @agents/kit-sheet

A panel laid over the screen, closed on every side: the title and Close in its top edge, buttons at its foot.

```ts
import { sheet } from "@agents/kit-sheet/terminal.ts";
```

`src/terminal.ts` draws the component as styled lines for a width, `src/gui.tsx` in native controls for Claude Desktop and VS Code (the same props, less the width; the manifest's `parts` says which functions each has), `src/contract.ts` has its model and the props each drawing is given, `src/model.ts` its view model (what is lit, quiet, drawn), and `src/stories.ts` one sample per state as data, which the catalogue draws with each drawing's adapter. The component is on `schema: 2` (see the [kit guide](../../README.md#schema-2-one-api-five-surfaces)). `e2e/` plays the stories in pi, Claude Code and VS Code and holds their snapshots.

```bash
pnpm drive ls kit-sheet                                    # the stories
pnpm drive live kit-sheet <story> --harness pi --watch     # one in a real session
```

For a dropdown rather than a sheet, use `dropdownWidth` and `dropdownLines` from `@agents/kit-sheet/dropdown.ts`. Pass all choices so their label and note columns stay aligned as the host pages. The title and optional context sit in the top border; the host supplies a bottom-border hint for the keys or clicks it actually supports.

For a compact terminal sheet above a control, `@agents/kit-sheet/popover.ts` supplies `popoverSize(columns, preferred)`, `popoverLeft(columns, width, clickColumn)` and `popoverLines({ title, width, body })`. Give it kit lines with the menu's own hit IDs. The card adds two edge rows; the host chooses its vertical position, routes keys and clicks, and restores focus when it closes.

What it can do on each surface is in the [catalogue](../../catalog/COMPONENTS.md); how to paint and use it, in [the kit guide](../../README.md).
