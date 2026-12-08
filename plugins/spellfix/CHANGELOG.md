# Changelog

## [Unreleased]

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
