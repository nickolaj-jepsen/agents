---
name: retro
description: "Find what to change in the agent setup from past sessions, this one or many, and build the picks."
disable-model-invocation: true
argument-hint: "[target, complaint or session]"
metadata:
  version: 0.2.0
  uses: [mine, writing-for-agents]
  summary: "Finds what to change in your agent setup from this session or many, and builds your picks."
  category: understand-decide
  credit: "Adapted from [Matt Pocock’s retro](https://github.com/mattpocock/skills)."
---

The user wants their agent setup changed so that what went wrong in past sessions goes right next time. The setup is everything an agent works with: instructions, skills, tools, hooks, checks and access. Find the changes from evidence, let the user pick, then build the picks.

## Scope

The arguments set which sessions are the evidence. Say in a line which scope you took and what you'll read, then go.

- None: this session. The conversation in context is the evidence. When part of it was compacted away, read it whole with the reader's `session latest --cwd <dir>` command.
- A session ("the last one here", an id): that session, through the reader.
- A target, a complaint or a hunch ("agent-setup", "the hub keeps announcing the wrong state", "why is it lazier in this repo?"): every session that bears on it. A bare name means: how has this been going, and what would improve it?

The reader and the rules for reading sessions live in `mine`. Read [mine](../mine/SKILL.md) whenever you use the reader (including when this session was compacted). Its evidence, findings and privacy sections hold here, and its reply section is for when it runs alone.

## Findings

A finding is a point where a session went worse than it should have, with its evidence. The bar depends on the scope:

- **Many sessions**: a count, as mine has it. One run is an anecdote.
- **One session**: no count can exist, so the finding passes the **counterfactual** test, in all three parts. It cites the turn where things went wrong. The change it points at would already have been in play at that turn. With that change the agent gets it right the first time. A candidate that fails a part is an observation: mention it and give it no change.

What to look for:

- **Navigation**: the agent took long to find a file or a fact. A pointer where it looked first sends the next one there.
- **Checks**: it made a mistake a linter, type check, test or hook could have caught. Read the repo's own check command and CI first: a check that exists but sits unwired or broken is the finding. A repo with no guardrail, neither a pre-commit hook nor a CI job running its checks, is a finding by itself.
- **Review**: a mistake got past review. The reviewer reads a diff and has context to spare, so standards are its to enforce. The implementer is the one under context pressure.
- **Tool economy**: an expensive tool call, a token-heavy CLI or MCP server, or a call sequence the agent worked out by trial.
- **Dead weight**: an instruction in a steering file that changed nothing, or one a check could enforce.
- **Access**: a fact the agent needed and could not reach, such as dev-server logs or read-only access to a service.

## Changes

Each finding gets the change that removes its cause.

- **Where.** Fix it where the cause is: the target's own text or scripts; the harness or an extension, through its extension points instead of patches to its built-ins; the repo; the environment. A personal preference goes into agent instructions or memory only when the user asks for it to apply beyond the task.
- **Which rung.** Take the cheapest change that holds, in this order:
  1. **Cut** or correct the text that asked for the behaviour. This is nearly free.
  2. **Tool**: change a tool or its error message so the failure can't happen. It holds without anyone remembering it.
  3. **Check**: a lint rule, hook or CI job, when the rule has no legitimate exceptions. A mechanical violation (a fixed pattern, a banned API, an import shape, a file location) always gets one, in whichever of the repo's linter, pre-commit hook or CI is cheapest.
  4. **Prose**: a new instruction, last. Every later session pays for it in context, and it is the first thing ignored. A judgement call for review goes in the file the reviewer reads, such as `CODING_STANDARDS.md`. `AGENTS.md` and `CLAUDE.md` load into every session, so they take pointers to other files and little else.
- **Promotion.** A finding whose fix was already built once, as the note, git history or a memory shows, proves that rung failed. Propose the next rung up: the same rung restated louder fails the same way.
- **Built-ins.** In Claude Code, repeated denials of read-only calls are `/fewer-permission-prompts`'s job. Name it in the prose and leave the allowlist to it.

## Reply

Answer first, in plain words: what the sessions show, including "nothing worth changing" when that's the answer. Then the findings, most consequential first, each with its count or turn, a line of evidence and its change, and the one you'd start with. Say what you didn't read.

End with the pick list, one line per change: `N. <finding> · <k of N, or turn n> · <build|/grill-me|/brainstorm>`. The route is `/brainstorm` when the approach is still open, `/grill-me` when it is clear but holds decisions, and build when it is straightforward. Keep the route last on the line: the `answer` plugin turns a reply that ends in such a list into a form to pick from, and reads the route off the end of each row.

## After the picks

Do what the user says with the list: build the picks in this session and run the repo's checks, look into the open ones, or hand a finding to the routed skill. Because `/brainstorm` is user-invoked only, follow a picked `/brainstorm` route by reading `../brainstorm/SKILL.md` beside this skill directory if it is present; otherwise ask the user to run `/brainstorm <finding>`. If `/grill-me` isn't installed (for example in a bundle-only install), run a short structured Q&A inline or tell the user. Text an agent will read follows [writing for agents](../writing-for-agents/SKILL.md). Commit by the repo's own rules.

## The note

A run over many sessions keeps a note: `findings/<target>.md` in `.agents/store/` (create the folder if it is missing, and from another worktree use its absolute path), never committed. For a project target, write it to that project's `.agents/store/`; for a global or cross-repo target, write it to the repo that owns the target, or the current checkout's `.agents/store/` if none owns it. It holds the date and the runs read, then each finding with its evidence, its change, the rung the change used and its status: built, open, or rejected with the user's reason. Mine's privacy rules bound what it quotes. A run over one session adds to it only the findings left open.

When the note already exists this is a rerun. Read it first, pass `--since <its date>` to the reader and update it in place. A rejected finding stays off the list unless its reason no longer holds, and a built one that shows up again is a promotion.
