---
tagline: "The frame around pi's prompt: the editor's top border with the session's name and its readings, and the terminal title."
featured: false
requires:
  - "`git`, when a frame's footer is installed beside it (the [`footer`](../footer/) plugin reads it)"
order: 1
---

pi only. The session you started draws it; subagents don't, and neither does a headless run.

- **The top border** names the session (`/name`), carries pi's `↑3` hint when the draft is scrolled and pi's working spinner in front of the label, and says `failed` when the last turn ended on an error. It keeps pi's retry, compaction and branch-summary message in the label's place.
- **The border's readings**, on the right: the share of the model's window the session has used and the window itself, and — while [`footer`](../footer/) is installed — what the session was priced at and how fast the model answered; then the two chips that condense the transcript (tools, then thinking). The context pill opens pi's session tree, which is where a full window gets navigated.
- **The terminal title** is the label, the folder, how long the session has been going and, when it wants you, the state word.

The line under the editor is not this app's: [the footer](../footer/) draws it, with the model, the
checkout and its branch. Install both and the readings sit on the border, where it has room for
them, and the footer leaves them out — nothing is measured or drawn twice. Install this one alone
and the frame keeps its border, its label and its title over pi's own footer, and the border reads
the window's share itself.

Nothing here is a new command. The session's own name, pi's session tree and the two condense
toggles are reached through pi's own keybindings, so a click reads as one more press of the key that
already means it.

## Narrow terminals

The border gives way before the label does: the meters go from the right, then the window, and the
two chips stay to the end. At 70 columns a deep run folder still shows its label, its chips and the
share of its window.

## What it needs

Only pi. Beside [`footer`](../footer/) it is the frame a session is written in, and beside
[`spellfix`](../spellfix/) its editor bridge underlines the draft's misspellings whichever of the
two plugins loads first.

No Agent Hub, no daemon and no desktop service is involved. Herdr is not needed either: the frame
draws in an ordinary terminal, and inside a Herdr terminal nothing about it changes.

`waiting` covers both a dialog a tool of the turn opens and a dialog another plugin opens for the
agent while no tool runs: [`claude-peers`](../claude-peers/) announces an inbound approval it is
holding for the person on `agents:claude-peers:approval-state`, and the frame listens for that
channel rather than for a host feature beside it. A dialog the person opened themselves counts as
neither.

## Missing is absent

A reading the host cannot give is left out: no context before pi measures one, no cost for a model
that is free, no speed until a reply took long enough to measure, and no `0` standing in for any of
them. What the border shows as a cost is pi's own estimate from the model's published prices
(`usage.cost`), not a statement about an account.

## The editor's bridge

Live underlining needs a hook on every drawn line and the draft when it changes, which pi's editor
API does not offer. Publishing a frame publishes that pair on pi's event bus
(`fireproof:editor-hooks:offer`), and a listener asks for one at session start
(`fireproof:editor-hooks:request`), so load order alone decides nothing. A frame that publishes it
offers:

```ts
type Bridge = {
  add(decorator: { decorateLine?(line: string): string; onEdit?(draft: Draft): void }): void;
  /** The editor on screen now; a frame builds a fresh one for every session. */
  current(): Draft | undefined;
};
```

The editor a decorator is handed is never one whose session has ended: a session's end detaches it,
so a decorator that survives a `/reload` falls back to pi's own editor text rather than reaching
through a dead one.

## The readings' bridge

The border draws what the session has spent, and [`footer`](../footer/) is the plugin that measures
it. This app asks for those readings on pi's event bus at each draw
(`agents:footer:readings:request`), and the footer offers them
(`agents:footer:readings:offer`). The shape is one call, and the way back:

```ts
type Offer = {
  border(): {
    percent?: number;
    window: number;
    meters: { id: string; text: string }[];
    /** What the border drew, by `context`'s and the meters' ids; none when nothing fitted. */
    drew(ids: readonly string[]): void;
  };
};
```

The border answers with what actually reached the row it drew: it gives up the furthest meter
first, the share after them, and at a width narrower than its own label minimum it draws no reading
at all. A reading it did not draw is not claimed, so the footer's own row still draws it — the row
is narrower, so in practice that is a dialog over the editor or a session the border could not
measure, and a reading neither can fit is absent from both rather than shown twice.

Load order alone decides nothing, since either plugin asks or offers again at session start. With no
footer installed nobody answers, and the border takes the window's share from pi itself.

## What it leaves out

The footer's words and the host's configuration (`$PI_FOOTER_CONFIG`) belong to
[`footer`](../footer/). The Agent Hub registry, its waiting counts and its `/agents` control are not
part of this app, and nothing here needs them. Neither are the personal prompts, delegation
profiles, usage collection or telemetry of the configuration this was extracted from.
