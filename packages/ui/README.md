# UI kit

One design system for the plugins on both clients. A terminal component is drawn once, as styled lines, and pi and Claude Code's terminal each only paint those lines, so the two cannot drift apart. Claude Desktop and VS Code get their own drawing with native controls.

The [component catalogue](catalog/COMPONENTS.md) lists every component and where it is drawn. The [rendered catalogue](https://nickolaj-jepsen.github.io/agents/dev/) shows them in both terminals. The [layout reference](../../skills/agent-plugin-dev/references/style.md) holds the rules every component follows.

## How it fits together

`packages/ui/components/` holds one package per component (`band, `buttons`, `card`, `detail`, `fields`, `frame`, `image`, `list`, `notice`, `prose`, `sheet`; each has a short README with what it draws); beside it are `packages/ui/core`(the line model, tokens and painters the components share) and`packages/ui/catalog`.

| Part                                                                          | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`core/src/lines.ts`](core/src/lines.ts) (`@agents/kit-core`)                 | The line model: spans with a colour role and a face, the control a span or row belongs to, wrapping and inline Markdown in cells.                                                                                                                                                                                                                                                                                                           |
| [`core/src/tokens.ts`](core/src/tokens.ts)                                    | The numbers and glyphs. One edit restyles every plugin on both clients.                                                                                                                                                                                                                                                                                                                                                                     |
| `<component>/src/contract.ts` (`@agents/kit-<component>`)                     | What a plugin passes in and gets back. No host imports.                                                                                                                                                                                                                                                                                                                                                                                     |
| `<component>/src/terminal.ts`                                                 | The component as lines for a width.                                                                                                                                                                                                                                                                                                                                                                                                         |
| [`core/src/paint/pi.ts`](core/src/paint/pi.ts)                                | Lines as pi's themed strings, and where each control sits on its row.                                                                                                                                                                                                                                                                                                                                                                       |
| [`core/src/paint/claude.tsx`](core/src/paint/claude.tsx)                      | Lines as Claude Code elements: a plain `Button` per control, plus the ring and its keys taken through `ui.key`, a keybinding's action on buttons that draw nothing, the hover fill, the keyboard hint, a control that takes the focus ring when it mounts (`autoFocus`) and the engine's quote rail round a block (`quoted`).                                                                                                               |
| `<component>/src/gui.tsx`                                                     | The component in native controls for Claude Desktop and VS Code: the same function names and props as `terminal.ts`.                                                                                                                                                                                                                                                                                                                        |
| [`core/src/paint/gui.tsx`](core/src/paint/gui.tsx)                            | What every `gui.tsx` draws with: the `Gui` context, roles, `capital`, icons, spans as `Text`, and `column` for a keyed column a host can scroll to.                                                                                                                                                                                                                                                                                         |
| [`core/src/paint/host.tsx`](core/src/paint/host.tsx)                          | A Claude Code mod's plumbing: choose a drawing by surface, `paneOptions`, the band shell and `onlyOwnRows`, and the keyboard of a pane that draws its own focus: holding the keys, the re-read after an open, the reclaim after a refused close, and the steps of its focus, key and scroll hooks, which the mod registers.                                                                                                                 |
| [`core/src/paint/pi-host.ts`](core/src/paint/pi-host.ts)                      | A pi extension's plumbing: `OneLineBand`, a widget above the prompt that is one line with controls the mouse presses, and no row while it has no line. `promptStand`, which stands an overlay on the rule over pi's prompt through a mark mounted above it (`PromptMark`, `rowsFromPrompt`). `Sidebar`, a screen in an overlay on the right behind a divider a drag moves, with its wheel, hover and keys (`sidebarFrame` keeps its width). |
| [`core/src/paint/checks.tsx`](core/src/paint/checks.tsx)                      | `expectNative`: the graphical house rules as assertions for a mod's tests.                                                                                                                                                                                                                                                                                                                                                                  |
| [`core/src/stories.ts`](core/src/stories.ts) and `<component>/src/stories.ts` | One set of sample props per state, drawn by every catalogue; [`catalog/src/registry.ts`](catalog/src/registry.ts) lists them all, and [`catalog/src/stories.gui.tsx`](catalog/src/stories.gui.tsx) draws the same props with each `gui.tsx`.                                                                                                                                                                                                |
| `<component>/e2e/`                                                            | The component's stories played in pi and Claude Code, and their snapshots.                                                                                                                                                                                                                                                                                                                                                                  |

Each component is a workspace package, `packages/ui/components/<component>`, named `@agents/kit-<component>`; its files are imported as `@agents/kit-card/terminal.ts`. A package lists the kit packages it imports as `workspace:*` dependencies, and an app lists the components it draws with.

A component's functions take props and a width and return `Line[]`. They never see a theme or an element, so they run the same in a test, in pi and in a Claude Code mod.

## Draw on Claude Desktop and VS Code

The graphical surfaces have a proportional font, native controls and a pane that scrolls itself, so a component has a second drawing, `<component>/src/gui.tsx`, with this convention:

- A function both drawings have goes by the **same name** in each. In `gui.tsx` it takes `(g: Gui, ...)` first and then the **same contract props** (for `prose`, `terminal.ts` is `prose({ text, width })` and `gui.tsx` is `prose(g, { text })`: the width goes, nothing else). The manifest's `parts` says which exports only one of them has, and why.
- `Gui` is `{ els, surface, caps, press, input, submit }` (from [`core/src/paint/gui.tsx`](core/src/paint/gui.tsx)). A control's `hit` becomes a native `Button`'s `onPress`, which calls `g.press(hit)`: a mod wires **one reducer** for both surfaces.
- Terminal-only props are ignored on the graphical surfaces: width, height, `top` and `offset` (the surface scrolls), `focused`, `hovered` and the pointer. The manifest says so per feature.
- What only a host can type (an editor element, a fuller sentence) is an option of the `gui.tsx` function, never a prop of `contract.ts`, which stays free of hosts.
- VS Code paints a `Button` by its `dimColor` alone, so a button's variant follows it; a Button never wraps, so a label past `tokens.gui.maxLabel` cells stays out of one: a long field value is set as text, and a step's Button keeps its short word alone. `expectNative` holds the rules on glyphs, hotkeys and frames.
- Draw with `g.els` and the roles, icons, `capital` and `spans` of `core/src/paint/gui.tsx`, never a literal colour. The numbers are `tokens.gui` in `tokens.ts`.

```tsx
import { paintLines } from "@agents/kit-core/paint/claude.tsx";
import { forSurface, guiOf } from "@agents/kit-core/paint/host.tsx";
import { prose as proseGui } from "@agents/kit-prose/gui.tsx";
import { prose } from "@agents/kit-prose/terminal.ts";

on("ui.render", { component: "Pane", requestId: "docs" }, async ($, e) => {
  const els = $.ui.resolve(e);
  return forSurface(e, {
    tui: () => paintLines(els, prose({ text, width }), { width }),
    gui: () =>
      proseGui(
        guiOf(els, e, (hit) => dispatch(hit)),
        { text },
      ),
  });
});
```

`forSurface(e, { tui, gui, desktop?, vscode?, mobile? })` runs only the drawing of the event's surface; `desktop`, `vscode` and `mobile` replace `gui` on that one. `paneOptions` opens a pane in the house style, and `bandShell` and `onlyOwnRows` carry the band's shell. In a mod's test, mount the screen with `surface: "vscode"` and `"desktop"` and call `expectNative(ui)` from `@agents/kit-core/paint/checks.tsx`.

A story is model data in `stories.ts`. Its manifest says which surfaces draw it, and the catalogue adapts it to each drawing. The catalogue mod mounts each supported VS Code and Desktop story (`pnpm turbo run test:claude --filter=@agents/kit-catalog`); the site's VS Code pictures come from [recording](../../tools/drive/README.md#site-media).

## Draw with a component

In pi, import the packages and paint with the theme:

```ts
import { choiceList } from "@agents/kit-card/terminal.ts";
import { paintLines } from "@agents/kit-core/paint/pi.ts";

const painted = paintLines(theme, choiceList(props, width), width);
// painted.lines are the rows; painted.cells say where each control is, for the mouse.
```

In a Claude Code mod, import the same way and paint with the elements of the render event:

```tsx
import { choiceList } from "@agents/kit-card/terminal.ts";
import { paintLines } from "@agents/kit-core/paint/claude.tsx";

return paintLines(els, choiceList(props, width), { press: (hit) => pick(hit), width });
```

A mod can't import outside its folder, and pi's loader resolves no aliases, so `pnpm turbo run build` bundles what an app imports into its `dist/`: there are no copies of the kit to keep in step. Add the package to the app's `devDependencies` as `workspace:*`.

A screen both halves of a plugin draw is written once, in the plugin's `src/lib/`, and imports the kit packages. [linear-issue's screen](../../plugins/linear-issue/src/lib/screen.ts) is the example: it returns lines and decides what a key does, and each half only paints and delivers keys.

The kit keeps no state and registers no hooks. A plugin holds the state (what is chosen, where the keyboard is) and passes it in, the same way on both clients. [The catalogue mod](catalog/src/claude.tsx) shows the hooks a Claude Code site needs for the kit's own focus.

## Add or change a component

```bash
pnpm turbo run kit-new -- status-line                                          # scaffold packages/ui/components/status-line/ (terminal and graphical) and register its stories
pnpm install                                                                   # link the new package
pnpm drive live kit-status-line default --harness pi --watch                   # watch it in a real session; rebuilds on save
pnpm turbo run e2e:update --filter=@agents/kit-status-line                     # record it in pi and Claude Code
pnpm turbo run test --filter=@agents/kit-catalog                               # the parity check reads those snapshots
```

`kit-new` also adds the component's stories to `catalog/src/registry.ts` and the package to the catalogue's and the site's dependencies. `drive live` runs in your terminal: [the driver's guide](../../tools/drive/README.md#live-mode) says how to use it.

1. Put the types in `src/contract.ts` and draw in `src/terminal.ts` and in `src/gui.tsx`. Use roles from `lines.ts` and glyphs from `tokens.ts`, never a colour or a literal glyph. Give each control a `hit`, on its row or on its spans.
2. Add a data story per state in `src/stories.ts`, naming it from the manifest feature it shows. The catalogue draws the same model on each supported surface.
3. Fill in `src/manifest.ts`: what it is for, its `parts` (the exports of each drawing, and why a drawing lacks one), and its features: the fields each covers, the capabilities it needs, the story that shows it and any `limits`. What each surface answers is derived from those ([schema 2](#schema-2-one-api-five-surfaces)); "not built yet" is not a reason.
4. Record and run the tests. [`parity.spec.ts`](catalog/src/parity.spec.ts) fails when a client's snapshot is not exactly the shared drawing at its width, or when the two clients differ at the same width.

Test the mouse first. Hover and click every control in a real session on each client before trying a key, in every place the component is drawn: a pane, the band and the transcript differ in focus and in who holds the keyboard.

To change how something looks everywhere, edit its `src/terminal.ts` or `core/src/tokens.ts` and record again. Both clients change together.

## Schema 2: one API, five surfaces

Every component uses `schema: 2` in its `manifest.ts`. [`catalog/src/fixture/`](catalog/src/fixture/) and [`schema2.spec.ts`](catalog/src/schema2.spec.ts) show each check firing.

- **Surfaces** are `pi`, `claude-terminal`, `vscode`, `desktop` and `mobile`, each drawn by `terminal` or `gui`. [`surfaces.ts`](core/src/surfaces.ts) is the one table of what each can do. A fact has a value, a note and a source; one nobody has checked is `unverified()`, and the types treat it as absent. Add a fact when you learn one, with where you checked it.
- **Contracts** hold the model every surface honours. A field that needs a capability is named in a `needs` table (`focused: "keyFocus:kit|ring"`), and `Props<Model, typeof needs, S>` keeps the fields surface `S` can honour (on a union, those all of them can). Passing the rest is a type error naming the field. A drawing narrows with `can(ctx, "inputRows:many")`, never by a surface's name. List the model's fields with `modelFields<Model>()([...])`, which fails on one left out.
- **Manifests** are `as const`. They declare `parts` (the exports of each drawing, `none: <why>` for a drawing without one) and features that name the `fields` they cover and the capabilities they `need`. A feature's answer on each surface is derived from the table, never written; a `limits` entry makes it `partial` for a limit of the component itself. The catalogue fails on a model field or a gated field that no feature covers.
- **Exports** are held by `exports.check.ts`, compiled by `check-types`: `assertExports<typeof import("./gui.tsx"), PartsOf<typeof manifest, "gui">>(true)` fails on a stray export or a missing part. Helpers a drawing needs go in `internal.ts`, which apps may not import (the lint says so), or stay unexported. The catalogue's claude program is where `.tsx` compiles: add the two lines to [`catalog/src/exports.check.ts`](catalog/src/exports.check.ts).
- **Stories** are plain data in `stories.ts`: one model and each drawing's `ext`. What needs a host element (an `Input`) or the terminal's lines (a described body) is built by an adapter: [`catalog/src/adapters.tsx`](catalog/src/adapters.tsx) for the graphical drawings, [`catalog/src/terminal2.ts`](catalog/src/terminal2.ts) for the terminals, and `registry.ts` hands the catalogues the result. The manifest says which surfaces draw a story: those where a feature that names it is not `no`. A component is registered once, its manifest and stories together, in `components` in `registry.ts`.
- **View models** (`src/model.ts`, pure, `view(model, surface)`) are snapshotted per story on all five surfaces, with the same decisions grouped, in `e2e/__snapshots__/model/`. That is the parity check; nothing is mounted.
- **Events** go through the drawing context, the same on every surface: `press(hit)`, `input(hit, text)` and `submit(hit, text)` (`Gui` for the graphical drawings, `terminalCtx` and `piCtx` for the terminals).

## The design foundation

What a graphical drawing is built from, in `core`; each piece has a story to look at it alone (`pnpm drive goto kit-catalog foundation/roles --harness vscode`, then `icons`, `light`, `panel`, `rhythm`). The house rules that use them are in [the layout reference](../../skills/agent-plugin-dev/references/style.md#graphical-surfaces).

- **Type roles** (`tokens.type`: `title`, `heading`, `section`, `body`, `caption`, each a `Text` `size` and `weight`). A drawing calls `typed(g, role, words)` (`typedSpans` for spans) and never picks a size; a count or a time adds `tabular`. A terminal has one size, so `typed(role, text)` in `lines.ts` keeps the look it always had: bold for a semibold weight, dim for `caption`. **VS Code's webview draws no `Text` size** (the table's `textSize` is `false` there), so `typed` draws a `title` or `heading` as the host's own Markdown heading, which has real sizes, and a `section` as semibold and dim; Desktop and mobile take `size` as the types say, which nobody has driven.
- **Panels** (`panel(g, {}, …parts)`, `panelLines(lines)`). What opens in place sits in one: an editor, a note, a warning with its own actions (Close's question is one), an opened row. A filled well on graphical surfaces, a rail on the terminal. A list that is always there is not a panel.
- **Meaning icons** (`core/src/icons.ts`: `priority:high`, `kind:stale`, `decision:apply`, `state:error`, `field:project`). `meaning(g, name)` draws the kit's `Svg` in the meaning's tone; `meaningSpan(name)` is the glyph in its role on a terminal. Add a meaning there, with its drawing in `paint/gui.tsx`'s `ICONS`. An `Svg` is an image and keeps its colours on any theme, so tones are mid-tones (`foundation/light` shows them on white and on near-black).
- **Row rhythm** (`tokens.gui.row`; `rowOf` and `rows`). A row is its line plus one pad above and below whether or not a Button is in it (a Box may carry no height, so the beat is padding), and rows stand one gap apart.

## What still differs between the clients

The facts about each host, with their evidence, are the capability table, [`core/src/surfaces.ts`](core/src/surfaces.ts); this is the prose behind the terminals' rows.

- **Hover.** pi reports the pointer, and the row under it gets a bold label. Claude Code inverts a `Button` under the pointer and nothing turns that off, so the painter swaps the row's colours first: the row keeps them and sits on a soft fill.
- **Keyboard focus on Claude Code.** The engine inverts whatever its focus ring rests on. A site that wants the kit's pointer and bold label instead keeps the ring on nothing: it draws `ring` (its keys on buttons that draw nothing), moves its own focus in a `ui.key` hook (`ringKey`), and keeps the ring off its controls in a `ui.focus` hook (`ringLanding`). A pane seated `full` raises no `ui.key`, so there `ring` also draws the seat's buttons (`SEAT`): the engine's ring rests on one that runs Enter's action, and a step lands beside it. A row of the band above the prompt keeps the ring on a seat as well (`ring(..., { isBand: true })`, and `seated` in its `ui.focus` hook), for the keys read at once, which raise no `ui.key`: on nothing, an Enter among them presses nothing.
- **Who has the keyboard on Claude Code.** A pane or the band has it only after `ctrl+x tab` or a click there. `keysHint` draws the line that says so.
- **The rail of a transcript card.** On Claude Code it is the engine's quote border, which also runs beside blocks the engine draws.
- **Blocks.** Text entry is each host's own field, in the row an `input` slot keeps for it: pi's is one row and follows the cursor, Claude Code's wraps and stands alone on its rows. A slot of several rows takes each client's field of several lines, which brings its own rules. Block Markdown is a `markdown` slot for the host's renderer, or `prose` where the rows have to be counted, as in a body that scrolls.
- **A key the person binds.** A mod cannot define a keybinding action, but it may borrow one (`app:toggleDiffNoiseFilter` while nothing handles it), and the engine presses only a mounted `Button` that names it. `actionKey` mounts one that draws nothing; draw it whenever the key should work, including when the band shows nothing.
- **A panel over the screen.** pi lays a `sheet` over the transcript, with no foot where it stands on the prompt's rule. Claude Code frames a pane itself, a box above the prompt or a rule beside the transcript, with its own Close, so a mod draws `sheetHead` and the body.

## Snapshots and the catalogue

The catalogue is built from the components' stories and manifests.

```bash
pnpm drive test kit --png                                      # compare every kit package's snapshots and write pictures
pnpm turbo run media                                           # replay stories and record the crops the site shows
node packages/ui/catalog/src/build.ts --check                     # validate the manifests and the generated files without writing
```

Commit the snapshots and the regenerated `catalog/COMPONENTS.md` and kit index in `AGENTS.md`, which `pnpm turbo run catalog:docs` (and `build`) writes. The crops are generated, not committed, and the site reads the catalogue itself (`apps/site/src/loaders/kit.ts`).
