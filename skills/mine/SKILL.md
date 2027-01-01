---
name: mine
description: "Find out from past Claude Code, pi and Antigravity sessions how the user's agents have been working: how often, how well, what goes wrong and why. Use when agents keep doing something, when asked how well or how often a skill, plugin, tool or hook works, or before improving one from session logs. It answers and stops. Not for looking up what one session did, or log cleanup."
argument-hint: "<question, complaint or target>"
metadata:
  version: 0.0.3
  summary: "Answers a question about how your agents have worked, with counts from past sessions."
  category: utilities
---

The user has a hunch or a complaint about how their agents have been working, and the past transcripts hold the evidence: "the hub keeps announcing the wrong state", "why is it lazier in this repo?", "how well do the mod tools work?". Find out whether it's true, how often, and what causes it. The reply is the answer: `/retro` is the skill that turns findings into changes to pick from and builds them.

- The arguments are the question, in the user's words. They may name a target, a symptom, a repo or only a feeling. Say in a line what you take the question to be and which evidence you'll read, then go. Don't bend it into the nearest skill or tool when it's about something wider.
- A bare name ("ideate") means: how has this been going?
- With no arguments the question is the one in the conversation. Ask what to look at only when there is none.

## Evidence

`python3 <skill-dir>/scripts/sessions.py` (substitute this skill directory's absolute path) reads Claude Code, its work profile, pi, and Antigravity (`agy` and `agy-app`) transcripts, read-only. `--help` has every flag. `--since` skips transcripts older than that date by file mtime and `session <id>` narrows by path first, while full-history scans still read every session and can take a minute or more: give unscoped calls a long timeout or run them in the background. A pi-agents agent's turns live in pi-agents' own store, which the reader doesn't read yet, so it sees the spawn and result messages but not the agent's conversation.

- `runs <matchers> [--since DATE] [--show IDS|all]`: a signal header, then one line per run of a skill, tool or command. `--show` prints runs condensed.
- `work --path SUBSTR [--mention REGEX]`: your typed turns in the recent sessions that edited or discussed something. It shows what was decided and why, and the complaints already made.
- `prompts [--cwd SUBSTR] [--grep REGEX] [--since DATE]`: the first prompt of every session, for questions about a repo or a kind of work that no matcher covers.
- `session <id>`: one whole session condensed.
- `skills [--since DATE]`: every skill's runs, typed and model-loaded, and its last use, then the installed skills that never ran. It is the baseline for "is it this skill?" and the answer to "what do I use?".

Matchers, by what the question is about:

- A skill: `--skill <name>`. A run lasts until another skill is invoked, so it often includes later work, and its error counts are pointers. `via` says whether it was typed or the model reached for it, `body` which copy ran, `ver` which commit's text.
- Any target: a session counts up to its first `mine` or `retro` load, since what follows quotes other sessions. Work done after one is found with `work`, or with `--skill mine` or `--skill retro`, which read those skills' own runs.
- A pi extension or tool: one `--tool` per tool name it registers (read its source). The header says how many sessions offered the tool and how many called it. Offered and never called is a description problem.
- A CLI: `--cmd <binary>`, plus `--tool` for a harness tool that wraps it. `--help` calls and an error followed by a retry point at discoverability.
- A hook, a setting or a symptom: `--text <regex>` on its distinctive output, such as a block message. A blocked call followed by a rephrased retry of the same intent is probably a false positive, and the same denial repeating suggests a missing allow rule.
- A skill that asks questions: the header splits answers into recommended, other, custom and so on. Read the question before interpreting those counts. A leading option can produce almost unanimous agreement. Look for what users asked for in their own words or changed afterward before proposing a default.

Transcripts are rarely the only evidence, and often not the fastest:

- The target's own logs, source and docs. Read the docs page the repo's agent instructions point to before judging a system.
- Its git history: when every run behind a problem predates the latest change, it may already be fixed.
- Memories that mention it, which are corrections someone already wrote down.
- A baseline. "Is it this repo?" or "is it this skill?" needs the same number from elsewhere before it means anything.
- Prior art, when the user asks for it or the right approach is open.

## Reading many runs

With a handful of runs, read them yourself with `--show`. With more, take the most recent, keep a few from each version, and say how many you left unread. Hand batches of about eight to fresh, read-only subagents on a fast, cheaper model (e.g. `model: "sonnet"` in Claude Code, the `researcher` or `reviewer` profile in pi, or a `flash` subagent in Antigravity), and say how many you're starting.

Give each one the question, its run ids, the reader command to run itself and the privacy rules below. Ask for notes in its reply and no files. A fresh subagent can't see this conversation, so the brief stands alone, and subagents must not spawn further subagents (in pi, keep `spawn: true` off). Per run, what's worth asking for: the first point where it went worse than it should have, with its turn number, or "clean"; what the user did once the target's part was done; and what went wrong that wasn't the target's fault.

A correction is the user redirecting, repeating themselves, rejecting an approach or interrupting. "Yes", "no" and a letter in an interview are answers.

## Findings

- Count. "7 of 20 runs" with their session ids is a finding, and one run is an anecdote: mention it, don't build on it. Rank by how many runs something hit and what it cost the user in corrections, interrupts and abandoned runs.
- Look for desire paths as well as failures. A follow-up most runs share is a step the target could offer itself, and a tool-call sequence the agent works out again each time is a script to bundle.
- Trace each finding to where its cause lives: the target's own text or scripts, the harness or an extension, the repo, or the environment. A cause shared with other targets is a finding about what they share.
- `work` shows earlier decisions. They are context: say when a finding runs against one.
- Ask the user only what would change the conclusion, such as a run you can't interpret. Labels and groupings are yours to choose.

## Reply

Answer the question first, in plain words, including "no, the data doesn't show that" when that's the answer. Then the findings, most consequential first, each with its count, a line of evidence, its cause and the change it points at. Use whatever shape fits the question, in prose or a plain list, and say what you didn't read.

The reply ends with the findings, and what happens next is the user's call. When findings point at changes, close with one line: `/retro <target>` turns them into changes to pick from.

## Privacy

Transcripts are private.

- Condensed transcript text never goes to disk. A note about findings holds counts, session ids and a short quote or paraphrase.
- Never quote a secret, and quote a phrase rather than a passage. Runs marked work profile, and memories under `~/.claude-work/`, are paraphrased, never quoted.
- A subagent's brief repeats these rules and names runs by id instead of pasting transcript text.
