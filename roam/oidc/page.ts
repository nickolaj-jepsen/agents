// The scripts that run before anyone is signed in. The sign-in token is kept as Roam's own link
// pages keep it: in localStorage, with no cookie.
import { PAGE_SIGN_IN_STORAGE, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { type NamedProvider, pathOf } from "./config.ts";

/** What this tab's login under way has to come back with. */
const STATE = "fireproof.oidc.state";
/** The address this tab opens once signed in. */
const OPEN = "fireproof.oidc.open";
/** Set for one load of a signed-out page that is not to redirect. */
const STAY = "fireproof.oidc.stay";
/** The browser's last sign-in here that the file ends by its age: its id, and when. */
const ENDS = "fireproof.oidc.ends";

/** `value` as JavaScript inside a script element, which a `<` in it can't end. */
const js = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c");

/** The buttons' look, in the tokens the signed-out page loads, as Roam's own link pages use them. */
const BUTTONS = `
.fireproof-oidc { position: fixed; inset: auto 0 15vh; display: flex; flex-wrap: wrap; justify-content: center;
  gap: var(--semantic-dimension-space-gap-small); padding-inline: var(--semantic-dimension-space-padding-medium);
  pointer-events: none; }
.fireproof-oidc button { box-sizing: border-box; max-inline-size: 100%; pointer-events: auto; cursor: pointer; border: 0;
  min-block-size: var(--semantic-dimension-size-x-large); padding: 8px 20px;
  border-radius: var(--semantic-dimension-radius-small); font: var(--semantic-typography-ui-primary);
  background: var(--semantic-color-background-fill-primary); color: var(--semantic-color-text-on-primary-fill); }
.fireproof-oidc button:hover { background: var(--semantic-color-background-fill-primary-hover); }
.fireproof-oidc button:focus-visible { outline: 2px solid; outline-offset: 2px; }
`;

/** Offers `providers` on a signed-out page, or goes to the first one set to redirect. */
export function signedOutScript(providers: readonly NamedProvider[]): string {
  if (providers.length === 0) return "";
  const offered = providers.map(({ name, settings }) => ({
    title: settings.title,
    origin: new URL(settings.redirectUri).origin,
    path: pathOf(name),
    auto: settings.autoRedirect === true,
  }));
  return `(() => {
  // A forward to the loopback port has no way back from the provider: the owner link is for that.
  const offered = ${js(offered)}.filter(({ origin }) => origin === location.origin);
  if (offered.length === 0) return;
  const at = location.href;
  const remember = () => sessionStorage.setItem(${js(OPEN)}, at);
  // Roam loads the page again both after Sign out and when a sign-in ends by itself. After a sign-out the provider
  // would sign the page straight in again, so that one waits for a click.
  const hasExpired = () => {
    const { signIn, at } = JSON.parse(localStorage.getItem(${js(ENDS)}) ?? "{}");
    return Date.now() >= at && (sessionStorage.getItem(${js(PAGE_SIGN_IN_STORAGE)}) ?? "").startsWith(signIn + ".");
  };
  const how = performance.getEntriesByType("navigation")[0]?.type;
  const stays = sessionStorage.getItem(${js(STAY)}) !== null;
  sessionStorage.removeItem(${js(STAY)});
  const auto = offered.find(({ auto }) => auto);
  // Back from the provider is someone who wants another way in.
  if (auto && !stays && (how === "reload" ? hasExpired() : how !== "back_forward")) {
    remember();
    return location.replace(auto.path);
  }
  addEventListener("DOMContentLoaded", () => {
    const look = new CSSStyleSheet();
    look.replaceSync(${js(BUTTONS)});
    document.adoptedStyleSheets.push(look);
    const row = document.createElement("div");
    row.className = "fireproof-oidc";
    for (const { title, path } of offered) {
      const button = document.createElement("button");
      button.textContent = "Sign in with " + title;
      button.onclick = () => { remember(); location.assign(path); };
      row.append(button);
    }
    document.body.append(row);
  });
})();`;
}

/** The page at a provider's path: starts a login, and ends it when the browser is sent back. */
export function signInPage({ name, settings }: NamedProvider, nonce: string): string {
  const path = pathOf(name);
  const again =
    settings.chooseAccount === true
      ? "try again and choose it."
      : `sign out at ${settings.title} first.`;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pi Roam</title>
<link rel="stylesheet" href="/fonts/elanor/niphra-sans.css">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="/_pi-roam/sign-in/owner/link.css">
<main>
<p id="status" role="status">Signing in…</p>
<div id="ways" hidden>
<p id="leave" hidden><a></a></p>
<p><a href="${path}">Try again</a></p>
<p><a id="other" href="/">Other ways to sign in</a></p>
</div>
</main>
<script nonce="${nonce}">
(async () => {
  const title = ${js(settings.title)};
  const find = (id) => document.getElementById(id);
  find("other").onclick = () => sessionStorage.setItem(${js(STAY)}, "1");
  const fail = (text) => {
    find("status").textContent = text;
    find("ways").hidden = false;
  };
  const post = async (body) => {
    const answer = await fetch(${js(path)}, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }).catch(() => undefined);
    return answer?.ok || answer?.status === 403 ? answer.json().catch(() => undefined) : undefined;
  };
  const back = new URLSearchParams(location.search);
  history.replaceState(null, "", ${js(path)});
  if (!back.has("code") && !back.has("error")) {
    const login = await post({});
    if (!login?.to) return fail(title + " can't be reached.");
    sessionStorage.setItem(${js(STATE)}, login.state);
    return location.replace(login.to);
  }
  // Only the tab that started a login may end it, so nobody can sign this browser in as themself.
  const state = sessionStorage.getItem(${js(STATE)});
  sessionStorage.removeItem(${js(STATE)});
  if (state === null || state !== back.get("state")) return fail("This sign-in was not started here.");
  if (back.has("error")) {
    const error = back.get("error");
    post({ state, error });
    if (error === "access_denied") return fail(title + " refused the sign-in.");
    return fail(title + " could not sign you in" + (/^[a-z_]{1,40}$/.test(error) ? " (" + error + ")." : "."));
  }
  const done = await post({ state, code: back.get("code") });
  if (done?.leave) {
    const link = find("leave").firstChild;
    link.href = done.leave;
    link.textContent = "Sign out at " + title;
    find("leave").hidden = false;
    return fail((done.account ? title + " signed you in as " + done.account + ", an account that" : "This account")
      + " may not use this Pi. To use another one, " + ${js(again)});
  }
  if (!done?.token) return fail("Something went wrong.");
  localStorage.setItem(${js(SIGN_IN_STORAGE)}, done.token);
  if (done.lastsMs) {
    // A minute early: the server counted from a little before this.
    const ends = { signIn: done.token.split(".")[0], at: Date.now() + done.lastsMs - 60_000 };
    localStorage.setItem(${js(ENDS)}, JSON.stringify(ends));
  }
  const open = sessionStorage.getItem(${js(OPEN)});
  sessionStorage.removeItem(${js(OPEN)});
  location.replace(open ?? "/");
})();
</script>`;
}
