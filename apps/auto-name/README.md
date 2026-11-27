---
tagline: "Name a pi session after its first exchange, the way Claude Code does, with one small request on the session's own model."
featured: false
order: 12
---

pi only, and the session you started: print, json and RPC runs, and the subagents other plugins
start, are left alone.

- The first successful reply names the session: a few words saying what the work is, written where
  `/name`, `--name` and the picker's rename write it. The picker, the footer and the terminal title
  show it from then on.
- A name that is already there stays. `/name`, `--name` and a peer's name win, and renaming or
  clearing the name later leaves the session as you left it: it is asked once, never again.
- A session that arrives with history (resumed, forked or imported) is not named; only the first
  exchange of a session that starts here is.

## Try it

From this checkout, build and load it in a new interactive session:

```bash
pnpm turbo run build --filter=@nickolaj-jepsen/auto-name
pi -e ./apps/auto-name/dist/pi/index.ts
```

This plugin is private and unreleased; it is not installed by the published plugin bundle.

## Prior art

[Claude Code](https://code.claude.com/docs/en/sessions#name-your-sessions) generates a short title
from the first prompt with a background small-model request, while preserving explicit names.
Pi provides `setSessionName` but no automatic naming. This extension uses that native metadata,
waits for the first successful reply, and uses the selected session model rather than requiring
a separate small-model provider.

## Cost and privacy

One request per session, made beside the conversation: it adds no turn, shows nothing, and nothing
it says reaches the model again.

- **What is sent is the first exchange**: the person's first prompt and the first assistant reply
  that has text, each cut to 1200 characters. No tools, no tool output, no images, no context files,
  no system prompt of the session, and no secrets read from disk.
- **It runs on the session's own model**, so it costs what that model charges for about 1,000 input
  tokens plus a short reply. There is no separate cheaper model configured. Reasoning models use
  minimal effort and have room for thinking; providers may add a thinking budget to the output cap.
- **It is bounded**: `maxTokens` 1024 (before provider thinking adjustments), no retries and 8 seconds,
  after which the request is dropped.
- **It is spent once, even when it fails**: the attempt is written into the session file before the
  request goes out, so a reload, a crash, a failure or a `/new` mid-request does not ask — or bill —
  a second time. A request still out when the session is replaced or reloaded is dropped, and its
  answer names nothing.
- The session's id goes with the request, which gateways that route on it (the opencode one) require
  of any request from a session.

The attempt sits in the session file as an `auto-name/attempt` custom entry: invisible in the
transcript, and read only to know the one ask is spent.
