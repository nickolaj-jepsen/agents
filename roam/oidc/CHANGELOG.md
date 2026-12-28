# Changelog

## [Unreleased]

- `chooseAccount` has the provider ask which account to use at every sign-in, so someone refused can try again with another one without signing out there first.

## [0.2.0] - 2026-12-25

- Lets in people other than the owner with `people`: each group at your provider gets a role in Roam, from member to owner.
- `owner` can be left out when `people` is set, and `scopes` asks the provider for more than `openid profile`.
- Signs out whoever `owner` named, and the Pi owner's linked devices, when you change it or remove its provider.
- Tells someone who is refused which account they came with and where to sign out of it, and logs why.
- `pi-roam config check` says when a provider can't be reached, its secret can't be read, or the Pi does not answer at its `redirectUri`.
- The log names the provider and its error when a sign-in fails.
- `autoRedirect` signs in again by itself when a sign-in ends by its age, and leaves Back and other ways to sign in open.
- Names the browser in your list of sign-ins, and draws its buttons like Roam's.
- Many sign-ins started at once no longer push out one under way.

## [0.1.0] - 2026-12-21

- Signs a Pi's owner in with any OpenID Connect provider, set up in `fireproof.oidc.json`.
