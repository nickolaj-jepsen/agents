# OpenID Connect sign-in

Signs a Pi's owner in with an OpenID Connect provider, such as Kanidm, Keycloak or Authentik. A
signed-out page offers a button per provider, or goes to one by itself. The owner link still works,
and is the way in when the provider is down.

Only the owner gets in, until you say [who else may](#let-other-people-in).

## Requirements

- A Pi on a public `https` address, with its host name added under Public address in Settings
- A client at your provider, for the authorization code flow with PKCE

## Set it up

1. Make a client at your provider. Its redirect URI is the Pi's address, then
   `/_pi-roam/sign-in/<name>/`, with a name you choose. It needs the scopes `openid` and `profile`.
2. Describe the provider in `~/.config/pi/server/default/fireproof.oidc.json`, under that name:

   ```json
   {
     "providers": {
       "kanidm": {
         "title": "Kanidm",
         "issuer": "https://idm.example.com/oauth2/openid/roam",
         "clientId": "roam",
         "redirectUri": "https://roam.example.com/_pi-roam/sign-in/kanidm/",
         "owner": { "claim": "sub", "value": "7d1f3c52-0000-0000-0000-000000000000" }
       }
     }
   }
   ```

3. Run `pi-roam config check`. It says which providers are offered, and why one is not.

The file is read as you save it. Without one, the plugin does nothing.

## Settings

| Key            | What it is                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `title`        | The provider's name, as the button shows it                                                        |
| `issuer`       | The provider's issuer URL, exactly as its discovery document gives it; `https` only                |
| `clientId`     | The client's id                                                                                    |
| `clientSecret` | For a confidential client: `"$NAME"`, a variable of the server's, or `"!command"`, which prints it |
| `redirectUri`  | The Pi's address, then `/_pi-roam/sign-in/<name>/`                                                 |
| `scopes`       | More scopes to ask for, such as `["groups"]`, when your provider wants one for the claim           |
| `owner`        | The claim of the ID token that names you, and its value. Optional with `people`                    |
| `people`       | Who else may sign in, and as what; see [below](#let-other-people-in)                               |
| `autoRedirect` | `true` sends a signed-out page straight to this provider; after a sign-out it waits for a click    |

Up to four providers run at once.

## Who the owner is

Match on `sub` when you can. It never changes, and nobody can pick theirs. Many providers let people
change their `preferred_username`, so another person could take yours after you give it up. An
`email` counts only when the provider says it is verified.

The claim has to be in the ID token. The plugin does not ask the provider's userinfo endpoint.

## Let other people in

`people` names a claim that lists a person's groups, and says which group gets which role. It goes in the
provider's entry:

```json
"people": {
  "claim": "groups",
  "roles": {
    "owner": ["roam-owners"],
    "editor": ["developers"],
    "participant": ["support"],
    "viewer": ["everyone"],
    "member": ["guests"]
  },
  "signInDays": 7
}
```

| Role          | What it gives                                                                 |
| ------------- | ----------------------------------------------------------------------------- |
| `owner`       | Every power on the Pi, its plugins and settings too                           |
| `admin`       | Admin in Global: everything below it, and sharing it                          |
| `editor`      | Editor in Global: also change sessions and what is in them                    |
| `participant` | Participant in Global: also send messages to agents, and stop them            |
| `viewer`      | Viewer in Global: read every session and thing that is not in a Private place |
| `member`      | No role: they can sign in, and see what you give them or their group in Share |

**A participant can run commands on your server.** Roam's agents are not sandboxed: whoever sends them
messages can have them do anything that the user Roam runs as can do. Give `participant` and up only to
people you would give a shell to, or run Roam as a user that can do little.

- Someone in several groups gets the highest role. Someone in none of them is refused.
- Everyone signs in as a person of their own, an `owner` role too. Only the entry's own `owner` signs in as
  the Pi's first owner, whom the owner link is for.
- Each group also becomes a group of the same name in Roam, so you can give it a role in one project or
  session.
- The file decides what these groups may do in Global, and which of these people are owners. A change you
  make to that in Roam is undone at a later sign-in. Every other role you give stays.
- A change to the file counts at once. A change at the provider counts at the person's next sign-in, so
  theirs end after `signInDays` (7 when left out), on every device.
- Someone who lost their last group is signed out everywhere when they next sign in. Take `people` out of
  the file, and everyone it let in is.

The claim holds a text or a list of texts, compared whole. Some providers write a group as `name@domain`,
or by its id. With `"claim": "email"`, the values are addresses.

## Limits

- The first owner's sign-in is checked once. It then lasts until it goes unused for 400 days, whatever
  happens to the account at the provider. End one in Roam's settings.
- Someone removed at the provider stays in until their sign-in ends. An owner can end it sooner in Roam.
- Take a provider out of the file while Roam runs. Its people keep their roles if you do it while Roam is
  stopped.
- A client secret keeps nothing from the Pi's own agents, which run as the user that can read it. A
  public client with PKCE is as good here.
