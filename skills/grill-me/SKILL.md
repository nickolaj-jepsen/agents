---
name: grill-me
description: A relentless interview, in rounds, to sharpen a plan or design. Use only when the user names /grill-me; otherwise use grilling.
metadata:
  version: 0.1.1
  uses: [grilling]
  summary: "Starts a `grilling` interview when you type `/grill-me`."
  category: modified-public
  credit: "Reworked from the latest version of [Matt Pocock's `grill-me`](https://github.com/mattpocock/skills)."
---

Load the `grilling` skill (Claude Code: call the Skill tool with "grilling"; pi: read its SKILL.md), then run its session on the plan in the arguments, or on what the conversation is about if there are none.
