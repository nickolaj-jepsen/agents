---
name: improve-codebase-architecture
description: "Explore deeper module designs with a visual report and interview."
disable-model-invocation: true
metadata:
  version: 0.3.0
  uses: [codebase-design, grill-me]
  summary: "Explores deeper module designs with a visual report and interview."
  category: modified-public
  credit: "Adapted from [Matt Pocock’s improve-codebase-architecture](https://github.com/mattpocock/skills)."
---

# Improve Codebase Architecture

Surface architectural friction and propose **deepening opportunities**: refactors that turn shallow modules into deep ones. The aim is testability and AI-navigability.

This skill is built on a shared design vocabulary, and _informed_ by the project's domain model where the repo records one:

- Read [codebase design](../codebase-design/SKILL.md) for the architecture vocabulary (**module**, **interface**, **depth**, **seam**, **adapter**, **leverage**, **locality**) and its principles, and [DEEPENING.md](../codebase-design/DEEPENING.md) for dependency categories and seam/testing discipline. Use these terms exactly in every suggestion, and don't drift into the glossary's avoided substitutes.
- When the repo keeps a glossary (`GLOSSARY.md`) or decision records (`docs/adr/`), the glossary's domain language gives names to good seams, and the ADRs record decisions this skill should not re-litigate. Read them; this skill never writes them.

## Process

### 1. Explore

**Scope before you scan: YAGNI.** Deepening a module pays off by making future changes to it easier, so put extra weight on the parts of the codebase that have recently changed. Decide _where_ to look before you look:

- If the user named a direction (a module, a subsystem, a pain point), take it, and skip the inference below.
- Otherwise, inspect recent commit history for file-level hotspots (`git log -n 100 --format= --name-only | sort | uniq -c | sort -rn | head -30`, or `git log --stat` over a smaller window), and let the areas that keep coming up pull your attention first. If changes are scattered with no clear hotspot, widen the net.

Read the project's glossary and any ADRs in the area you're touching first, when it has them.

Then spawn a sub-agent with a fresh context window to walk the codebase. Don't follow rigid heuristics; explore organically and note where you experience friction:

- Where does understanding one concept require bouncing between many small modules?
- Where are modules **shallow**, with an interface nearly as complex as the implementation?
- Where have pure functions been extracted just for testability, but the real bugs hide in how they're called (no **locality**)?
- Where do tightly-coupled modules leak across their seams?
- Which parts of the codebase are untested, or hard to test through their current interface?

Apply the **deletion test** to anything you suspect is shallow: would deleting it concentrate complexity, or just move it? A "yes, concentrates" is the signal you want.

### 2. Present candidates as an HTML report

Write the report to `reports/architecture-<area>-<YYYY-MM-DD>.html` inside `.agents/store/` (in the checkout the session started in; from another worktree use its absolute path) when `.agents/store` exists. Otherwise write to a gitignored or temp directory (e.g. `mktemp -d`). Print the absolute path. If a desktop session is available (not headless or over SSH without a display), open it for the user (`xdg-open <path>` on Linux, `open <path>` on macOS, `start <path>` on Windows).

Follow [HTML-REPORT.md](HTML-REPORT.md) for the self-contained HTML scaffold, candidate card fields, diagram patterns, tone, and **Top recommendation** section. Classify each candidate's dependencies using [DEEPENING.md](../codebase-design/DEEPENING.md#dependency-categories).

**Use the project's glossary for the domain, when it has one, and the codebase design vocabulary for the architecture.** If the glossary defines "Order," talk about "the Order intake module," not "the FooBarHandler," and not "the Order service."

**ADR conflicts**: if a candidate contradicts an existing ADR, only surface it when the friction is real enough to warrant revisiting the ADR. Mark it clearly in the card (e.g. a warning callout: _"contradicts ADR-0007, but worth reopening because…"_). Don't list every theoretical refactor an ADR forbids.

Do NOT propose interfaces yet. After the file is written, ask the user: "Which of these would you like to explore?"

### 3. Grilling loop

Once the user picks one or more candidates, read [the grilling procedure](../grill-me/SKILL.md) and walk the decision tree with them: constraints, dependencies ([DEEPENING.md](../codebase-design/DEEPENING.md)), the shape of the deepened module, what sits behind the seam, what tests survive.

To explore alternative interfaces for a deepened module, follow [DESIGN-IT-TWICE.md](../codebase-design/DESIGN-IT-TWICE.md) for the parallel sub-agent pattern.

This skill records nothing in the repo: no glossary terms and no ADRs. The agreed design stays in the chat, as the grilling procedure leaves it.
