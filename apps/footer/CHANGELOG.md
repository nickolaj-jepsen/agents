# Changelog

## [Unreleased]

## [0.0.1] - 2026-11-30

- First version: the line under the prompt in both harnesses. In pi it is the footer, with the model and its effort, another extension's statuses, a cache that stopped holding, the checkout and its git, and the readings; in Claude Code it is the row under the prompt's hint, with the model, the effort, the context, the cost, the checkout and its branch.
- Each part is a control that opens the canonical command rather than a copy of a menu: the model its picker, the effort its effort control, the checkout `/open`, the branch `/git`. In pi it needs no frame plugin, and a click is the key the editor already binds.
- In pi the readings sit on the editor's top border when a frame (`chrome`) draws one, and in the row when it does not, so nothing is measured or drawn twice.
- The host's own colours, watched providers, router models and short model names are read from `$PI_FOOTER_CONFIG`, or from `$PI_CHROME_CONFIG` when that is the one a machine sets.
- A reading the host cannot give is left out rather than drawn as a zero.
