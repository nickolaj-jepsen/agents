---
name: writing-for-agents
description: "Rules for writing instructions agents follow. Use before writing or editing a SKILL.md, AGENTS.md or CLAUDE.md, not for other docs."
metadata:
  version: 0.1.1
  summary: "Writes instructions that agents can follow and verify."
  category: modified-public
  credit: "Adapted from [Matt Pocock’s writing-for-agents](https://github.com/mattpocock/skills)."
---

Reference for writing any document an agent consumes: a skill, an `AGENTS.md` / `CLAUDE.md`, or a pointed-to doc. The same levers make each predictable, because the agent follows the same _process_ every run rather than producing identical output.

For skills, read [`SKILL-MECHANICS.md`](SKILL-MECHANICS.md) for frontmatter, invocation choice, and router skills.

## Context pointers

A **context pointer** sits in the agent's context, names out-of-context material, and encodes when to reach it (a skill's description, or a line in `AGENTS.md` naming a doc). The pointer's _wording_, not its target, decides when and how reliably the agent reaches it. A must-have target behind a weak pointer is a variance bug: sharpen the wording first; inline the material only if sharpening fails.

A pointer states what the material is and lists the **branches** that should trigger it (distinct cases the document handles). Every always-loaded word costs on every turn, so prune pointers harder than bodies:

- **Front-load the leading word**: the pointer is where it triggers.
- **One trigger per branch.** Collapse synonyms that rename the same branch; keep only genuinely distinct ones.
- **Cut identity the body already carries.**

## The two loads

Every document and pointer spends one of two budgets:

- **Context load**: always-loaded material sitting in the agent's window every turn (`AGENTS.md` lines, model-invoked skill descriptions), spending tokens and attention whether or not it fires.
- **Cognitive load**: the human's burden of knowing which documents exist and when to reach for each. The human is the index. Not a cost to minimise: it is the price of human agency; spend it where human judgement matters, remove it where it does not.

Material behind a pointer trades context load down to the pointer's own line; material with no pointer rides entirely on cognitive load.

## Information hierarchy

Documents mix two content types: **steps** (ordered actions) and **reference** (definitions, rules, facts consulted on demand) — all steps, all reference, or both. Place each piece on the **information hierarchy**, ranked by how immediately the agent needs it:

1. **In-file step**: what the agent does, in order.
2. **In-file reference**: consulted on demand. A flat peer-set (every rule of a review on one rung) is legitimate, not a smell.
3. **Disclosed reference**: pushed into a sibling or external file behind a context pointer, loaded only when the pointer fires.

Push too little down and the top bloats; push too much and you hide what the agent needs.

**Progressive disclosure** moves material down the ladder so the top stays legible. It protects the hierarchy more than it saves tokens. Branching is the cleanest test: inline what every branch needs, and push behind a pointer what only some branches reach. When a document has steps, un-disclosed reference buries them and turns attending to them into a coin-flip — a variance lever, not just a legibility one.

**Co-location** is the within-file companion: the ladder decides _how far down_ a piece sits; co-location decides _what sits beside it_. Keep a concept's definition, rules, and caveats under one heading so reading one part brings its neighbours. The document should read like documentation written for the agent. (Distinct from duplication: duplication repeats one meaning in two places; scattering fragments one meaning across many.)

**Sprawl** is a document simply too long, even when every line is live and unique. Attention thins across the excess. Cure it with the ladder: disclose reference behind pointers, and split by branch or sequence so each path carries only what it needs.

## Steps and completion criteria

Every step ends on a **completion criterion**, telling the agent when work is done. Two properties make it a lever:

- **Clarity**: can the agent tell done from not-done? A vague bound ("understanding reached") invites **premature completion**, attention slipping toward visible **post-completion steps** ahead. Defend in order: **sharpen the bound first**; only if it is irreducibly fuzzy _and_ you observe the rush, hide later steps by splitting across a real context boundary (a hand-off or subagent dispatch; an inline call leaves later steps in context).
- **Demand**: how much it requires. "Every modified model accounted for" forces thorough **legwork** (latent digging within the work) where "produce a change list" does not. Demand binds flat reference too ("every rule applied"), giving an all-reference document an exhaustiveness bar.

The strongest criteria are both checkable and exhaustive.

## When to split

Splitting spends one of the two loads, so split only when the cut earns it:

- **By sequence**: split steps where post-completion steps tempt the agent to rush the current one; hiding them drives deeper legwork. Beware merging sequences, which re-exposes later steps and invites premature completion.
- **By invocation** (skill-specific): see [`SKILL-MECHANICS.md`](SKILL-MECHANICS.md).

## Leading words

A **leading word** is a compact concept already in pretraining that the agent thinks with while running the document (_lesson_, _fog of war_, _tracer bullets_). Repeated as a token, never as a sentence, it anchors a region of behaviour in minimal tokens by recruiting existing priors. Coined words work if defined clearly, but pay in definition tokens what a pretrained word gives free; reach for an existing word first.

It anchors twice: in the body, _execution_ (calling up the same behaviour or focusing attention in flat reference); in a pointer, _invocation_ (shared language across prompts, docs, and codebase makes reaching the material reliable).

Refactor multi-word restatements into single leading words:

- "fast, deterministic, low-overhead" → _tight_ (a _tight_ loop).
- "a loop you believe in" → _red_, turning a fuzzy gate into a binary observable state (the loop goes _red_ on the bug, or it doesn't).

**Negation** is the failure mode beside this lever: prohibiting a behaviour pulls it into context and makes it _more_ available (_don't think of an elephant_). Prompt the **positive** ("write one-line comments") so the banned behaviour is never named. Reserve prohibitions for hard guardrails you cannot phrase positively, and pair them with the positive target.

## Pruning

- **Single source of truth**: keep each meaning in one authoritative place. **Duplication** costs maintenance and tokens, and inflates a meaning's rank on the ladder (the accidental inverse of a leading word, which repeats a token, never the meaning).
- **The environment as source of truth**: restating `package.json` scripts, config files, directory layouts, or `--help` creates a **cache** that earns its load only when the lookup is expensive. Cache what the agent cannot find by looking: unwritten conventions, reasons behind choices, gotchas no config confesses. Leave cheap lookups to the environment, where they cannot go stale.
- **Relevance**: cut lines that do not bear on the task (mere exposition, disclosable branches, or stale descriptions). Without pruning, documents accumulate **sediment**: stale layers that settle because adding feels safe and removing feels risky.
- **No-ops**: hunt sentence by sentence for instructions the model already obeys by default. The test (does it change behaviour versus the default?) is model-relative, settled by running the document, not debate. Delete failing sentences whole rather than trimming words. The same test grades leading words: a word too weak to beat the default (_be thorough_) is a no-op; replace it with a stronger word (_relentless_).
