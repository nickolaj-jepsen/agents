# Changelog

## [Unreleased]

- **Breaking:** needs Claude Code 2.1.352 or later.
- pi 1.8 and later: each spelling check's model call counts in the footer's cost and in `/session`.

## [0.3.1] - 2026-12-15

- Claude Code: a draft that starts with `!` is a shell command and is no longer spellchecked: it shows no count, and ctrl+q says so instead of opening the picker. pi already skipped it.
- Claude Code: adding a word makes the personal dictionary when the file is missing; the add key did nothing before.
- pi: the review names words as added only when a personal dictionary took them; with none configured it no longer says "added".
- Claude Code: the words `8` takes back are only those a personal dictionary actually took; when hunspell fails to add them they are no longer listed as added, as in pi.

## [0.3.0] - 2026-12-08

- **Breaking:** needs Claude Code 2.1.337 or later.
- Tab then Enter pressed quickly in the band now press the control Tab moved to, not the one before.
- Claude Code: an Enter read together with a Tab or an arrow in the band, as on a busy machine, is no longer lost.
- Claude Code asks Haiku for a JSON answer held to a schema, not lines of XML. An answer that is malformed, names a word not in the draft or offers a fix that is not a short plain word is ignored, so the draft changes only where a misspelling was flagged. pi keeps the XML answer.
- A fix in pi's answer must now be a short plain near-spelling of the flagged word in its own alphabet; any other text is ignored instead of put in the draft.

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-25

- First versioned release.
