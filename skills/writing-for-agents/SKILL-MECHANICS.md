# Skill mechanics

The skill-specific branch of [`writing-for-agents`](SKILL.md): frontmatter, invocation choice, and router skills. Everything else about writing it is the universal reference in `SKILL.md`.

## Frontmatter

Standard fields:

- `name`: kebab-case identifier matching the skill's folder name.
- `description`: the skill's summary or top-level context pointer (rules below).
- `disable-model-invocation`: optional boolean (`true` for user-invoked skills).
- `argument-hint`: optional short hint shown beside `/name` in interactive pickers (e.g. `[path-or-topic]`).
- `compatibility`: optional runtime or tool requirements when a skill needs specific binaries or environments.
- `metadata.*`: packaging fields such as `version`, `summary`, `uses` (sibling skills this skill reads or loads, so bundles install them together), `category`, and `credit`.

Writing `description`:

- **Never summarize the workflow in `description`.** A description that outlines the steps invites models to shortcut from the summary and skip reading `SKILL.md`. State what the skill is and when to reach it, not how it executes.
- **Model-invoked skills**: write in third-person trigger phrasing listing distinct branches ("Use when ..."), following the context-pointer rules in `SKILL.md`.
- **User-invoked skills** (`disable-model-invocation: true`): write a crisp one-line human-facing summary — no trigger lists, no workflow summaries, no CLI usage.

## Portability

Phrase instructions in terms of capabilities ("run a shell command", "spawn a subagent", "ask the user") rather than hardcoding one harness's tool names, unless a section explicitly branches on harness-specific mechanics.

## Invocation

Two choices, trading the two loads:

- A **model-invoked** skill omits `disable-model-invocation` and keeps a model-facing `description`, so the agent can fire it autonomously. You can still type its name: model-invocation always _includes_ user reach; a description only adds agent discovery, never removes the human's. The description stays loaded on every turn: permanent context load in exchange for discoverability.
- A **user-invoked** skill sets `disable-model-invocation: true`, removing its description from the agent's context. Only the human typing `/<name>` can invoke it. Zero context load, paid for in cognitive load: the human is the index.

Pick model-invocation only when the agent must discover and fire the skill on its own. If it only ever fires by hand — or is only read via an explicit file path from another skill — make it user-invoked and pay zero context load.

**Sharing across skills**: distinguish _autonomous invocation_ (blocked by `disable-model-invocation: true`) from _explicit file-reading_. A skill may read `../<sibling>/SKILL.md` (or a sibling reference file) directly by relative path even when `<sibling>` is user-invoked; declare `<sibling>` in `metadata.uses` so bundles install both together. Never instruct an agent to invoke `/<sibling>` autonomously when `<sibling>` sets `disable-model-invocation: true` — the harness hides it from autonomous invocation. When shared reference does not belong to any skill, put it in a plain external file any document can link to.

## Splitting by invocation

The invocation cut of splitting (the sequence cut lives in `SKILL.md`): split off a model-invoked skill when you have a distinct leading word or branch that should trigger autonomously (a trigger word you actually use in prompts). Because another skill can read a sibling's file directly via relative path and `metadata.uses`, cross-skill sharing alone does not require model-invocation; pay context load only when independent autonomous discovery earns it.

## Router skills

When user-invoked skills multiply past what you can remember, cure the cognitive load with a **router skill**: one user-invoked skill that names the others (or links bundled workflow files) and when to reach for each, so the human remembers one entry point. A router can read a sibling or bundled file directly (declaring sibling skills in `metadata.uses`), or tell the human which `/<name>` command to run, but it can never instruct the agent to invoke a user-invoked `/<sibling>` autonomously.
