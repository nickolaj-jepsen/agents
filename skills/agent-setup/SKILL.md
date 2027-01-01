---
name: agent-setup
description: "Change the user's own agent setup at its source and apply it: Claude Code, pi, Antigravity and Herdr, and their plugins, mods, skills, hooks, MCP servers and settings. Use to add, configure, repair, update or reload any of these, before editing a settings file. Not for other software's plugins or agents inside an app being built."
argument-hint: "[what to change]"
metadata:
  version: 0.3.0
  summary: "Changes, tests and safely applies your agent setup from one entry point."
  category: harnesses
  uses: [agent-plugin-dev, writing-for-agents]
---

Turn the requested setup change into a tested change at its source, then apply the smallest safe update. This is a router, not a replacement for the tools' instructions.

A question, a review or a design about the setup takes steps 1 and 2 and ends in the answer. A request that is only a reload, or only applying what is already built, starts at step 4.

## 1. Find the owner

Identify the affected surface and its persistent source before editing:

- The agents checkout is the `AGENTS_CHECKOUT` the installed `agents` wrapper exports, which a shell seldom has set: `grep AGENTS_CHECKOUT "$(command -v agents)"`. With no wrapper, take it from local repository instructions. Confirm it contains the expected `apps/`, `plugins/`, `skills/`, and `tools/` trees. Discover paths rather than assuming a home directory or checkout name.
- Read that checkout's `AGENTS.md` and `docs/development.md`, and the instructions for any other repository you need to change. For declaratively managed settings, find the configuration repository and its owning module.
- For Herdr, locate the active app home (including `HERDR_APP_HOME` or an explicit override). Read its generated `AGENTS.md` and, when changing a mod, the local type files it names. Treat these as version-matched API references, not files to edit. Distinguish user-owned customizations, shipped files, and artifacts deployed from the agents checkout.
- For harness settings, extensions, hooks, or MCP, consult the installed harness's documentation and the owning configuration. Establish which settings are generated and which can be edited directly.

Finish discovery with a source → build/configuration → runtime map for the affected surface. If ownership is ambiguous, resolve it before editing; if a required tool or checkout is absent, report the missing prerequisite rather than installing a replacement stack.

## 2. Load only the relevant route

Each route names its documents; read them before implementing. A path with no root is relative to the discovered agents checkout, not the installed skill directory.

| Change                                                                          | Read, then                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude/pi plugin UI, keys, mouse, focus, or a plugin that appears to do nothing | Load [agent-plugin-dev](../agent-plugin-dev/SKILL.md), with its `references/style.md` and `references/claude.md` or `references/pi.md` for the harness; `packages/ui/README.md` for the kit. Follow its house style and real-session verification procedure.                                                                                                                                                                                                                           |
| Skills, agent instructions, or context pointers                                 | [writing-for-agents](../writing-for-agents/SKILL.md), and its `SKILL-MECHANICS.md` when writing a skill; `docs/authoring.md` and `docs/releases.md`. Follow the repository's dependency, changelog, and registration rules.                                                                                                                                                                                                                                                            |
| Harness APIs, settings, hooks, or MCP                                           | `skills/agent-plugin-dev/references/upstream.md`, which indexes the offline Claude Code and pi manuals; the installed harness's own documentation where it is newer; for Antigravity, `~/.gemini/config/{skills,plugins,rules,mcp_config.json,hooks.json}`, `~/.gemini/antigravity-cli/settings.json`, and Antigravity's built-in `agy-customizations` guide; the configuration module's instructions. Use `agent-plugin-dev` too when an extension changes visible UI or interaction. |
| Herdr layouts, mods, keys, or appearance                                        | `~/.config/herdr-app/AGENTS.md`, or the same file in the app home step 1 found, with `AGENTS.local.md`, `herdr.d.ts` and `gpui-kit.d.ts` beside it; `apps/herdr-ui/README.md`. The nested layout and the mods that README lists are owned by `apps/herdr-ui` and published as `herdr-ui`; any other mod or setting belongs to declarative configuration or a user-owned clone.                                                                                                         |
| Driving agents, inspecting screens, or offering a session to the user           | `tools/drive/README.md` and `docs/testing.md`; `pnpm drive --help`. For Herdr/core automation, `herdr-app --help`, `hc --help` and Herdr's `AGENTS.md`.                                                                                                                                                                                                                                                                                                                                |
| Publication, reset, profile refresh, or reload                                  | `apps/agents-updates/README.md`; the installed `agents --help` and `agents status`. Use the available version's capabilities.                                                                                                                                                                                                                                                                                                                                                          |
| Supporting Nix/system configuration                                             | `docs/nix.md` for this flake; the owning repository's agent instructions. Follow its evaluation, build, sandbox, and approval rules.                                                                                                                                                                                                                                                                                                                                                   |

A task can take several routes. Load each needed specialist once; keep unrelated specialists out of context. Ask focused questions only for unresolved decisions, not facts the environment can supply.

## 3. Edit and prove the change

Edit the persistent owner, then use its prescribed formatters and focused checks. Preserve unrelated work and keep fixtures, state, and driver sessions isolated from the person's setup.

- For plugin UI, use the specialist's real-harness checks, including interaction and screenshots. Use canned scenarios rather than real prompts to reach a state.
- For Herdr mods, run the app's checker and inspect the result in a running app; a passing initial check does not exercise deferred renders or later states. Prefer an isolated app instance for development.
- For skills/instructions, check the description, routes, dependencies, and completion criteria against representative requests. Validate frontmatter and regenerate repository indexes with the repository's tools.
- For configuration, evaluate/build or use the repository's sandbox before live activation.

Use the drivers' documented watched/in-place workflow for a tight loop in sessions you own for this task. Track those sessions so cleanup cannot stop somebody else's work. If a required check cannot run, identify the gap and ask before live application that depends on it.

## 4. Apply narrowly; reload only when safe

A request to make a setup change normally includes a validated, targeted local application. It does not grant permission to push Git commits, switch/boot a system generation, force a restart, or disrupt unrelated sessions.

For the updates tool, use the documented `agents update <name>` workflow for the affected plugin, `--skill` for a skill, or the named Herdr UI artifact. Inspect the current state first and record what rollback would restore: `reset` returns to the pinned baseline, not necessarily the previously published override. Keep existing roots and snapshots intact. A change that lives in a worktree is published with `--checkout <worktree>`; the next plain `update` of that name publishes the wrapper's checkout over it. Use profile refresh through its configured launcher/helper contract rather than hand-editing generated profiles. Publication and Git release are separate operations.

What is already running picks up a publication in one of three ways. Say which applies before spending calls on it:

- **Claude Code** resolves plugins and skills at launch. Publish, then name the restart as the person's step; `--live claude` only reports that.
- **Antigravity** discovers skills and plugins from `~/.gemini/config/skills/` and `~/.gemini/config/plugins/` (synced by `agents-refresh` with `AGENTS_HARNESS=agy`). Publish a plugin with `agents update <name> --harness agy` and a skill with `agents update <name> --skill`, which takes no `--harness`, then restart or open a new conversation to pick up changes; `--live agy` only reports that.
- **pi** reloads in place. `agents update <name> --session self`, run inside the session to reload, asks that session alone and is applied when the turn ends; `--session ID` asks another by its id in `agents status` (or, where `update --help` says so, by its Herdr terminal's address), and `--live pi` every bridged pi session of this user, each when idle. A request is not an acknowledgement, and eligibility may change while queued. With an `agents` whose `update --help` lists no `--session`, run `"$AGENTS_REFRESH"` in the session and have the person type `/reload` there.
- **Herdr** watches its deployed `mods/` and `layouts/`, so `agents update herdr-ui` changes the live window with no restart. Check that this live change is acceptable before publishing; stage in isolation or ask if it could interrupt work. Verify the rendered behavior, not just the file write. Restart the app itself only when asked, with the command its `AGENTS.md` names.

Then choose the least disruptive path:

- **Owned test session:** use the driver's documented in-place reload when suitable; replay/restart only that test session if necessary.
- **Personal session:** establish the full affected set before requesting reload. Confirm there is no active work, draft input, open overlay, or unsaved extension state that reload could discard. Idle alone is insufficient; if observability or targeting is inadequate, ask or leave the change ready for the next launch. Never type a reload command into someone else's prompt. Use `--live pi` only after those checks.

When safe reload cannot be established, prefer next-launch readiness over interrupting the user. Use broader activation only with explicit approval.

## 5. Report the actual boundary reached

State the source changed, checks run, snapshot/configuration applied, and what the running app or harness demonstrably loaded. Separate **built**, **published/deployed**, **reload requested**, **acknowledged**, and **observed working**. Include unverified behavior, deferred reloads, and the applicable rollback path. Stop and clean up only the test sessions this task owns.
