# Changelog

## [Unreleased]

- Lets in people other than the owner with `people`: each group at your provider gets a role in Roam, from member to owner.
- `owner` can be left out when `people` is set, and `scopes` asks the provider for more than `openid profile`.

## [0.1.0] - 2026-12-21

- Signs a Pi's owner in with any OpenID Connect provider, set up in `fireproof.oidc.json`.
