// The scripts that run before anyone is signed in. The sign-in token is kept as Roam's own link
// pages keep it: in localStorage, with no cookie.
import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { type NamedProvider, pathOf } from "./config.ts";

const STATE = "fireproof.oidc.state";
const OPEN = "fireproof.oidc.open";

/** `value` as JavaScript inside a script element, which a `<` in it can't end. */
const js = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c");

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
  const go = ({ path }) => { sessionStorage.setItem(${js(OPEN)}, at); location.replace(path); };
  // Sign out reloads the page. The provider would sign it straight in again, so that one waits for a click.
  const auto = offered.find(({ auto }) => auto);
  if (auto && performance.getEntriesByType("navigation")[0]?.type !== "reload") return go(auto);
  addEventListener("DOMContentLoaded", () => {
    const row = document.createElement("div");
    row.style.cssText = "position:fixed;inset:auto 0 15vh;display:flex;flex-wrap:wrap;justify-content:center;gap:12px;pointer-events:none";
    for (const provider of offered) {
      const button = document.createElement("button");
      button.textContent = "Sign in with " + provider.title;
      button.style.cssText = "padding:12px 20px;font:inherit;cursor:pointer;pointer-events:auto";
      button.onclick = () => go(provider);
      row.append(button);
    }
    document.body.append(row);
  });
})();`;
}

/** The page at a provider's path: starts a login, and ends it when the browser is sent back. */
export function signInPage({ name, settings }: NamedProvider, nonce: string): string {
  const path = pathOf(name);
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pi Roam</title>
<link rel="stylesheet" href="/fonts/elanor/niphra-sans.css">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="/_pi-roam/sign-in/owner/link.css">
<main><p id="status">Signing in…</p><p><a id="again" href="${path}" hidden>Try again</a></p></main>
<script nonce="${nonce}">
(async () => {
  const title = ${js(settings.title)};
  const fail = (text) => {
    document.getElementById("status").textContent = text;
    document.getElementById("again").hidden = false;
  };
  const post = async (body) => {
    const answer = await fetch(${js(path)}, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }).catch(() => undefined);
    if (answer?.status === 403) return { refused: true };
    return answer?.ok ? answer.json() : undefined;
  };
  const back = new URLSearchParams(location.search);
  history.replaceState(null, "", ${js(path)});
  if (back.has("error")) return fail(title + " refused the sign-in.");
  if (!back.has("code")) {
    const login = await post({});
    if (!login?.to) return fail(title + " can't be reached.");
    sessionStorage.setItem(${js(STATE)}, login.state);
    return location.replace(login.to);
  }
  // Only the tab that started a login may end it, so nobody can sign this browser in as themself.
  const state = sessionStorage.getItem(${js(STATE)});
  sessionStorage.removeItem(${js(STATE)});
  if (state === null || state !== back.get("state")) return fail("This sign-in was not started here.");
  const done = await post({ state, code: back.get("code") });
  if (done?.refused) return fail("This account may not use this Pi.");
  if (!done?.token) return fail("Something went wrong.");
  localStorage.setItem(${js(SIGN_IN_STORAGE)}, done.token);
  const open = sessionStorage.getItem(${js(OPEN)});
  sessionStorage.removeItem(${js(OPEN)});
  location.replace(open ?? "/");
})();
</script>`;
}
