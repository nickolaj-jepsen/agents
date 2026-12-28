# OpenID Connect sign-in

Signs a Pi's owner in with an OpenID Connect provider, such as Kanidm, Keycloak or Authentik. A
signed-out page offers a button per provider, or goes to one by itself. The owner link still works,
and is the way in when the provider is down.

Only the owner gets in, until you say [who else may](#let-other-people-in).

## Requirements

- A Pi on a public `https` address, with its host name added under Public address in Settings
- A client at your provider, for the authorization code flow with PKCE

## Set it up

1. Install the plugin. This installs every Roam plugin of the repository; each does nothing until you set
   it up:

   ```sh
   pi-roam plugin install git:github.com/nickolaj-jepsen/agents@dist
   ```

2. Make a client at your provider. Its redirect URI is the Pi's address, then
   `/_pi-roam/sign-in/<name>/`, with a name you choose. It needs the scopes `openid` and `profile`. See
   [what your provider needs](#what-your-provider-needs).
3. Describe the provider in `~/.config/pi/server/default/fireproof.oidc.json`, under that name:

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

4. Run `pi-roam config check`. It says which providers are offered, and why one is not. It also says when
   nobody could sign in with an offered one: the provider can't be reached, the client secret can't be
   read, or the Pi does not answer at the address in `redirectUri`. It looks again every minute until that
   is fixed.

The file is read as you save it. Without one, the plugin does nothing.

## Settings

| Key             | What it is                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| `title`         | The provider's name, as the button shows it                                                             |
| `issuer`        | The provider's issuer URL, exactly as its discovery document gives it; `https` only                     |
| `clientId`      | The client's id                                                                                         |
| `clientSecret`  | For a confidential client: `"$NAME"`, a variable of the server's, or `"!command"`, which prints it      |
| `redirectUri`   | The Pi's address, then `/_pi-roam/sign-in/<name>/`                                                      |
| `scopes`        | More scopes to ask for, such as `["groups"]`, when your provider wants one for the claim                |
| `owner`         | The claim of the ID token that names you, and its value. Optional with `people`                         |
| `people`        | Who else may sign in, and as what; see [below](#let-other-people-in)                                    |
| `autoRedirect`  | `true` sends a signed-out page straight to this provider, also when a sign-in made here ends by its age |
| `chooseAccount` | `true` has the provider ask which account to use at every sign-in (`prompt=select_account`), if it can  |

Up to four providers run at once. With `autoRedirect`, a page still waits for a click after you sign out or
go back.

A provider that finds someone signed in may take that account without asking. Whoever has several, and came
with the wrong one, then has to sign out at the provider to use another. With `chooseAccount` they try again
and pick it. Google can do this. Leave it out for a provider that does not know `select_account`: it may refuse
the sign-in. With `autoRedirect` too, a page still goes to the provider by itself, which then asks.

The name of a provider stands for the accounts at its `issuer`. When you move to another issuer, give the
new one a new name: under the old name, a person there could get the account of someone else who had the
same `sub`.

## Who the owner is

Match on `sub` when you can. It never changes, and nobody can pick theirs. Many providers let people
change their `preferred_username`, so another person could take yours after you give it up. An
`email` counts only when the provider says it is verified.

The claim has to be in the ID token. The plugin does not ask the provider's userinfo endpoint.

When you change `owner`, or take it or its provider out, whoever it named is signed out. So is every
device that was signed in with a device link of the Pi's owner, yours too. Sign those in again. Whoever was
`owner` once can't come in by a group later: Roam still knows that account as the Pi's owner.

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
- A change to the file counts within a minute, or at the next start when Roam is stopped. A change at the provider
  counts at the person's next sign-in, so theirs end after `signInDays` (7 when left out), on every device.
  A device link does not make that longer.
- Someone who lost their last group is signed out everywhere when they next sign in. Take a group out of
  the file, and whoever has no other is signed out. Take `people` or the provider out, and everyone it let
  in is.
- While the file can't be read, over a syntax error or an unknown key, nobody is signed out: the last
  version that could be read counts. An entry that can't run, over its `redirectUri` for example, is not
  offered, but its `people` still count. A misspelled group or provider name counts as taking it out.

The claim holds a text or a list of texts, compared whole. Some providers write a group as `name@domain`,
or by its id. With `"claim": "email"`, the values are addresses.

## What your provider needs

These are from each provider's documentation and source. Those for Authentik and Keycloak are untried.

### Kanidm

- Make a public client; PKCE is on by itself. Give every group that may sign in a scope map with `openid`
  and `profile`.
- `preferred_username` is `name@domain`, until you turn on short usernames for the client
  (`prefer-short-username`).
- For `people`, add a claim map named `groups` to the client, or ask for the scope `groups_name`. Don't ask
  for the scope `groups`: it replaces the claim map with ids and `name@domain`.

### Authentik

- The `profile` scope sends `groups` by itself, with the names of the groups.
- `"claim": "email"` lets nobody in: Authentik says of every address that it is not verified. Match on `sub`
  or `groups`, or give the client an `email` scope mapping of your own.

### Keycloak

- Groups are in no token at first. Add a Group Membership mapper to the client, with the claim name
  `groups`, **Add to ID token** on and **Full group path** off. With the full path on, a group is
  `/developers`.
- For realm roles in place of groups, add the optional client scope `microprofile-jwt`, and ask for it:
  `"scopes": ["microprofile-jwt"]`. It sends the roles as `groups`.

## When a sign-in fails

Someone refused is told which account they came with, and where to sign out of it at the provider. Why they
were refused is in Roam's log, `logs/server.log` in the state directory that `pi-roam paths` names. It says
which claim did not match, or, when the ID token lacks it, which claims it had, and never a value. When the provider fails, its name and its answer are there too.

## Limits

- The first owner's sign-in is checked once. It then lasts until it goes unused for 400 days, whatever
  happens to the account at the provider. End one in Roam's settings.
- Someone removed at the provider stays in until their sign-in ends. An owner can end it sooner under
  People in Roam, but not another owner's: for that, take their group out of `owner` in the file.
- Someone you remove in Roam comes back as a new person when they sign in again. Take them out of their
  groups at the provider first.
- Take `people` and `owner` out of the file before you remove the plugin. Nothing ends the sign-ins it made
  once it is gone.
- A client secret keeps nothing from the Pi's own agents, which run as the user that can read it. A
  public client with PKCE is as good here.
