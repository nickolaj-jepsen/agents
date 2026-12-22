# OpenID Connect sign-in

Signs a Pi's owner in with an OpenID Connect provider, such as Kanidm, Keycloak or Authentik. A
signed-out page offers a button per provider, or goes to one by itself. The owner link still works,
and is the way in when the provider is down.

Only the owner gets in. Anyone else the provider knows is refused.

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
| `owner`        | The claim of the ID token that names you, and its value                                            |
| `autoRedirect` | `true` sends a signed-out page straight to this provider; after a sign-out it waits for a click    |

Up to four providers run at once.

## Who the owner is

Match on `sub` when you can. It never changes, and nobody can pick theirs. Many providers let people
change their `preferred_username`, so another person could take yours after you give it up. An
`email` counts only when the provider says it is verified.

The claim has to be in the ID token. The plugin does not ask the provider's userinfo endpoint.

## Limits

- A sign-in is checked once. It then lasts until it goes unused for 400 days, whatever happens to
  the account at the provider. End one in Roam's settings.
- A client secret keeps nothing from the Pi's own agents, which run as the user that can read it. A
  public client with PKCE is as good here.
