# Changelog

## [Unreleased]

- Follows a picked `/brainstorm` route by reading its skill file when installed (or asks you to run `/brainstorm`), and falls back cleanly when `/grill-me` isn't installed.
- Reads `mine` and uses `session latest --cwd <dir>` when the current session was compacted, and creates `.agents/store/` cleanly for project and cross-repo findings notes.

## [0.2.0] - 2026-12-17

- `/retro <target or complaint>` reads every session that bears on it, through `mine`'s reader, and ends in a list of changes to pick from. This is what `/mine` did before. `/retro` alone still looks at this session.
- Builds the changes you pick, and keeps a findings note per target that remembers what you rejected.
- A finding from one session has to cite its turn and a change that would have been in play there and got it right the first time. Anything less is mentioned and gets no change.
- A fix that was built once and came back is proposed one level stronger: a tool change, then a check, before more prose.
- Installs `mine` with it, and is listed under Understand and decide.

## [0.1.1] - 2026-12-15

- Its one-line summary is reworded to say what the skill does. What the skill tells the agent is unchanged.

## [0.1.0] - 2026-11-25

- First versioned release.
