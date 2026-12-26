# Claude Code mods

Use `plugin-authoring` (Claude Code built-in) for the installed version or the [offline mod manuals](upstream.md#claude-code). For the app layout, manifest and the API types (`pnpm turbo run types`), see [Authoring](../../../docs/authoring.md#change-or-add-a-plugin).

Contents: [Panes, bands, and focus](#panes-bands-and-focus) · [Kit focus and hover on the terminal](#the-kits-own-focus-and-hover-on-the-terminal) ([Focus ring & keys](#focus-ring--keys), [Scrolling](#scrolling), [Inputs](#inputs), [Bundling & $ rules](#bundling---rules)) · [Graphical surfaces](#graphical-surfaces) · [Test a mod](#test-a-mod) ([Looking at a graphical screen](#looking-at-a-graphical-screen))

## Panes, bands, and focus

- Draw a pane to `e.props.bodyColumns` and `e.props.scroll.bodyRows`. Claude chooses whether it docks or goes inline. If a pane opens on a wide terminal but not a narrow one, check whether it was opened on the user's action or by background work. The [pane manual](upstream/claude/mods-interface.md#when-a-pane-waits-for-a-wider-terminal) describes the width thresholds.
- A band (`AbovePrompt`) doesn't own the keys until it has focus. Test shortcuts with a draft in the prompt. If opening a pane replaces the band, hide the band **before** `$.ui.open` so the inline render uses the right space.
- The hint line under the prompt (`PromptHint`) takes a `Button`, and a click on it runs `onPress`. A pane opened from that press with `focus: true` gets the keyboard only while the prompt is empty. Over a draft, letters and Escape go on to the prompt until the person clicks in the pane, so make its rows clickable and draw its close (Claude Code 2.1.352).
- Terminal button focus follows the button's position across redraws. Keep the button order stable while focus moves. A click can press a button without moving the keyboard focus.
- Closing a pane from the mod skips that mod's own `ui.close` hook. Do the submit or cleanup work before calling `$.ui.close`, as [docfix](../../../plugins/docfix/src/claude.tsx) does.
- Keep state writes out of `ui.render`. If a mod shows nothing, check the session's debug log for rejected hooks or element trees. To send `Escape` then a letter in a terminal replay, put a short delay between them so the host doesn't read the sequence as Alt+letter.

## The kit's own focus and hover on the terminal

The engine draws focus and hover its own way, and the [kit's painter](../../../packages/ui/core/src/paint/claude.tsx) works round each. These were observed in Claude Code 2.1.325; recheck them after upgrading.

### Focus ring & keys

- **Keep the ring off buttons in normal sites:** The engine inverts the `Button` its focus ring rests on. To show the kit's pointer and bold label instead, keep the ring on nothing: draw `ring`, hand Tab, the arrows, Enter and the bound keys to `ringKey` in a `ui.key` hook matched to the site, and answer the site's `ui.focus` with `{}` (`ringLanding` turns the landing of a key read with others, which raises no `ui.key`, into a step). The site then owns the focus order of everything in it. Every mod's `ui.key` hook hears the prompt's keys too: match `component` and `requestId`, and pass the rest on.
- **Full-seat panes (`placement: "full"`):** A pane seated `full` raises no `ui.key` at all: draw `ring(..., { isFull: true })` there, put the engine's ring on `SEAT.rest` with `$.ui.focus` once the pane is full, let that landing through (`isSeatRest`), and `ringLanding` reads a landing beside it as a step (notes' reader). A `placement: "full"` open earns the window only from the person's press (a Button's `onPress`), not from a `ui.key` hook or work queued after one, and not while a draft holds the prompt (the rules of `focus`); Escape there raises `ui.close` (origin `person`) with `closeOnEscape`.
- **Band rows (`AbovePrompt`):** A row of the band above the prompt keeps the engine's ring on a seat too, for the keys read at once, which raise no `ui.key`: the engine moves its own ring for those and presses what it rests on for Enter, and on nothing that Enter is lost. Draw `ring(..., { isBand: true })`, which puts the seat's rest and `down` first in the row, and pass a landing on one of the row's own controls on as `next(seated(e))`: the ring rests on the seat, an Enter read with other keys presses it, and a Tab or Down read so lands on `down`, a step for `ringLanding` (answer `{}`, and the ring stays). A band's key names the mod whose element holds the ring, and no mod before the ring is seated, when every mod's band row hears it: keep a flag of your own, set when the ring lands on your control, and drop it when it lands on another plugin's (`ui.focus` matched `{ component: "AbovePrompt", plugin: "*" }`), on Escape and on typing. A mod cannot take the ring off its element again, only move it to another of its own.
- **Draw `ring` first:** The engine keeps its ring by a button's place among the site's buttons, not by its key. Draw `ring` first in the site: from nothing, Down or Tab read with other keys lands the ring on the site's first Button, which `ringLanding` takes for a step only when it is one of the ring's keys. A ring at rest on one mod's button in the band stayed there when another mod's row before it drew more buttons (Claude Code 2.1.337).
- **Hover inversion:** The engine inverts a `Button` under the pointer too. The painter gives a control's runs a `hover` with their colours swapped, so the inversion puts them back and the row sits on a fill. A `hover` on a `Text` outside a keyed `Box` makes the engine refuse the whole tree.
- **Bound hotkeys:** A plain `Button` with a `hotkey` prints `a: ` before its label. Bind letters, digits and punctuation marks (`/`, `?`) on zero-size buttons instead, as `ring` does. They are focus stops, so the same `ui.focus` hook keeps the ring off them.
- **Transcript cards & keyboard ownership:** The transcript keeps no focus ring; a card placed there takes its keys from the band, sharing one state with it. A click on a transcript row hands the keyboard to the prompt, and `$.ui.focus` cannot take it back. Escape hands it back with no event at all. A mod hears the keyboard arrive (`ui.focus` in its site) and leave by typing (`prompt.edit`, `prompt.change`) or by a transcript click (`ui.press` on a `Placed`). Draw `keysHint` so the person can see where their keys go.
- **Refused `closeOnEscape`:** With `closeOnEscape`, Escape hands the keys to the prompt even when a `ui.close` hook refuses the close. Opening the open pane again with `focus: true` (from `$.clock.after`, once the hook has answered) takes them back while the prompt is empty, as docfix does when Escape leaves its reader or asks before discarding.
- **Pane key map & destructive actions:** A pane binds letters, digits, punctuation marks, Enter and the arrows; take Left and Right in its `ui.key` hook, since Left passed on opens the agents view. Escape closes it unless a `ui.key` hook takes it, and any other key, Space included, goes to the prompt and takes the keyboard with it. Don't offer either as a key there. While a pane holds the keyboard, a word typed for the prompt presses the pane's letters: let a letter open, select or tick; keep anything that cannot be undone on Enter.

### Scrolling

- A tree taller than `bodyRows` scrolls, and the top goes first. docfix draws its screen two rows short of the pane: the keyboard hint's and a blank one.
- Where the engine scrolls the body (`scrollPane`), the arrows and the page keys passed on from the `ui.key` hook scroll it. A letter that should scroll is handed to the engine's scroll, `next({ ...e, action: "pane:scrollDown" })`; passed on as it is, it is typed into the prompt. Keep it a key of the `ring` too, with a press that does nothing, for a key read with others.
- The engine keeps how far a pane's scrolling body is scrolled when another text is drawn in it, whatever the Box is keyed by (Claude Code 2.1.337). Call `$.ui.scroll({ in: <pane id>, to: "start" })` when the text changes, as docfix does for the next piece of evidence. The test engine has no `$.ui.scroll` and rejects the call: catch it, and check the move with a scenario.
- Above the prompt of a 70x24 terminal a pane gets six body rows, whatever `rows` asks for. Draw something useful in that.

### Inputs

- To put the ring on an `Input` that was just drawn, call `$.ui.focus({ requestId, key })` after the state change: `autoFocus` only applies when the site takes the keyboard. While the field holds the ring, pass every key on in the `ui.key` hook. Escape takes the ring off the field, and the hook hears it go: keep `ring` drawn while a field is open, so the next arrow or Enter is the site's again (linear-issue).
- An `Input` of several rows that holds line breaks must stand at the pane's left edge. Set in by a padding or a margin, it cuts each line with `…` and hides what is typed, because it measures itself by the pane. A plain column `Box` round it is fine. A `label` gives it a hanging indent: `X: ` before the first row, the others under its words. Focused, it keeps a column at the right for its own hint (`⏎ · shift+⏎ new line`); without the ring it shows its text at full width and no hint.
- Escape in an `Input` moves the ring to the control before it, as Up from its first row does, and the `ui.focus` event is the same for both. Don't let that move throw away what was typed: keep the text from `onInput` and leave the ring to `ui.key`: linear-issue's Escape cancels the edit and nothing is saved on the Enter that follows. Down from the last row moves the ring to the control after it.
- An `Input` of one row shows a long value's start and hides what is typed past it. Give it `rows` of two or more and rows of its own: beside other text, or in a box with a height or a width, it cuts the value instead of wrapping. Its hint after the text cannot be removed, so give a key or a name as its `label` and let the painter's `input` slot set it in.

### Bundling & $ rules

- `$` may only be passed to a function declared at the top of the file or imported from the mod's own files, the kit or `@agents/host` (`engineHost($)`, `paneOpened`), which the build bundles into the mod. A helper defined inside `register` that takes `$` stops the mod from loading. The build bundles the mod into one scope, so a top-level function that takes `$` (`open($)`) also fails `claude plugin validate` when any `let open` exists anywhere in the bundle: name it for what it does (`openForm`). Across files it must be a `function` declaration, not an arrow in a `const`. `read` and `update` take an atom only in the file that declares it, so a helper in another file is handed closures over them, as [linear-issue's host](../../../plugins/linear-issue/src/claude/linear.ts) is.

## Graphical surfaces

Use the [kit](../../../packages/ui/README.md#draw-on-claude-desktop-and-vs-code) for Desktop and VS Code: a component's `gui.tsx` takes `(g: Gui, props)` with the same props as its `terminal.ts`, and `g.press(hit)` is the one reducer both surfaces share. Build the `Gui` with `guiOf(els, e, press)` and choose a drawing with `forSurface(e, { tui, gui })`, both from `@agents/kit-core/paint/host.tsx`. [linear-issue](../../../plugins/linear-issue/src/claude.tsx) draws both its terminal and its graphical pane this way. A component without a `gui.tsx` has no graphical drawing: add one with the component rather than drawing by hand.

What each graphical host can and cannot do is in the capability table, [`packages/ui/core/src/surfaces.ts`](../../../packages/ui/core/src/surfaces.ts), with the evidence for each fact; the kit's types, a manifest's answers and a drawing follow it. The types treat `unverified()` facts as absent. Several Desktop facts are sourced from the engine's API types, not a live Desktop session. Read the table for a quirk and add a fact to it when you find one; don't repeat it here. A drawing asks `can(ctx, "inputRows:many")`, never which surface it is.

Typing doesn't emit the terminal's prompt-edit events or redraw the band. The band redraws only when its props change: a turn starts or ends, or the prompt box changes width. A band that reads `$.prompt.read()` when it renders can stay blank or stale until then. See the [driver guide](../../../tools/drive/README.md#vs-code) for a resize workaround.

For scripted native inputs or selects, use the setter and dispatch the corresponding event, as in [linear-issue's VS Code scenarios](../../../plugins/linear-issue/src/e2e/vscode.scenarios.ts). `wait` can't see placeholder text, and clicking a button that reveals an input doesn't necessarily focus it: test Tab and typing.

## Test a mod

Use `await $.ui.mount({ ...PANE, surface })` for `vscode` and `desktop`. Exercise actions with `ui.press({ key })` and call the kit's `expectNative` from `@agents/kit-core/paint/checks.tsx`. This tests the element tree, not how the host closes a pane or transfers focus. Use the VS Code driver below and check [Desktop](../../../tools/drive/README.md#claude-desktop) by hand.

If a wrapper injects flags before `plugin test` and Claude reports “not run from this spelling,” use the repo's pinned Claude, which the `test:claude` task runs with a scratch `HOME`:

```bash
pnpm turbo run test:claude --filter=@nickolaj-jepsen/docfix  # validate and test one mod
```

### Looking at a graphical screen

Run from the repo root with the [VS Code driver prerequisites](../../../tools/drive/README.md#vs-code). Inspect the real narrow and wide layouts before lifting any height caps. The full-height shot shows the contents below the scroll edge, not what fits on screen.

```bash
out=$(mktemp -d)                                           # keep screenshots together
pnpm drive goto docfix open --harness vscode --size 420x800 # open the narrow panel with evidence expanded
pnpm drive sweep --out "$out"                              # capture narrow and wide layouts
pnpm drive resize 420 1500
pnpm drive eval '(() => { const s = document.createElement("style"); s.textContent = "[class*=paneBody_],[class*=abovePrompt_],[class*=band_]{max-height:none!important}"; document.head.appendChild(s); })()'  # lift caps in this webview only
pnpm drive shot "$out/full.png"                            # full-height narrow capture below the scroll edge
pnpm drive stop                                            # close the test window
```
