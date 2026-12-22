// The authorization code flow with PKCE, for one provider.
import { createHash, randomBytes } from "node:crypto";
import type { ProviderSettings } from "./config.ts";
import { readSecret } from "./secret.ts";

type Discovery = {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  readonly token_endpoint_auth_methods_supported?: readonly string[];
};
type Started = { readonly verifier: string; readonly nonce: string; readonly expiresAt: number };
export type Claims = Readonly<Record<string, unknown>> & { readonly sub: string };

const LOGIN_MS = 10 * 60_000;
const MAX_STARTED = 100;

const random = () => randomBytes(32).toString("base64url");

export class Oidc {
  readonly #settings: ProviderSettings;
  /** Logins under way by `state`, the oldest first. */
  readonly #started = new Map<string, Started>();

  constructor(settings: ProviderSettings) {
    this.#settings = settings;
  }

  /** Starts a login: where the browser goes, and the `state` it has to come back with. */
  async start(): Promise<{ readonly to: string; readonly state: string }> {
    const { authorization_endpoint } = await this.#discover();
    // Anyone may start one, so they are bounded.
    for (const [state, { expiresAt }] of this.#started) {
      if (expiresAt > Date.now() && this.#started.size < MAX_STARTED) break;
      this.#started.delete(state);
    }
    const state = random();
    const verifier = random();
    const nonce = random();
    this.#started.set(state, { verifier, nonce, expiresAt: Date.now() + LOGIN_MS });
    const to = new URL(authorization_endpoint);
    const { owner, people, scopes = [] } = this.#settings;
    const email = [owner?.claim, people?.claim].includes("email") ? ["email"] : [];
    const query = {
      response_type: "code",
      client_id: this.#settings.clientId,
      redirect_uri: this.#settings.redirectUri,
      scope: [...new Set(["openid", "profile", ...email, ...scopes])].join(" "),
      state,
      nonce,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    };
    for (const [key, value] of Object.entries(query)) to.searchParams.set(key, value);
    return { to: to.href, state };
  }

  /** Ends the login `state` with its `code`: what the provider says of whoever signed in. */
  async finish(state: string, code: string): Promise<Claims> {
    const started = this.#started.get(state);
    this.#started.delete(state);
    if (started === undefined || started.expiresAt <= Date.now())
      throw new Error("oidc: unknown or expired login");
    const claims = await this.#redeem(code, started.verifier);
    const { issuer, clientId } = this.#settings;
    const valid =
      claims.iss === issuer &&
      [claims.aud].flat().includes(clientId) &&
      (claims.azp === undefined || claims.azp === clientId) &&
      typeof claims.exp === "number" &&
      claims.exp * 1000 > Date.now() &&
      claims.nonce === started.nonce &&
      typeof claims.sub === "string" &&
      claims.sub !== "";
    if (!valid) throw new Error("oidc: the ID token is not for this login");
    return claims;
  }

  /**
   * The claims of the ID token `code` buys. Its signature is not checked: it comes from the issuer
   * itself, over TLS (OpenID Connect Core 3.1.3.7, rule 6). Never take one from the browser here.
   */
  async #redeem(code: string, verifier: string): Promise<Claims> {
    const { clientId, clientSecret, redirectUri } = this.#settings;
    const { token_endpoint, token_endpoint_auth_methods_supported: methods } =
      await this.#discover();
    const headers = new Headers();
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    if (clientSecret === undefined) body.set("client_id", clientId);
    else {
      const secret = await readSecret(clientSecret);
      // Basic is the default of a provider that names no method.
      if (methods === undefined || methods.includes("client_secret_basic")) {
        const pair = `${formEncode(clientId)}:${formEncode(secret)}`;
        headers.set("authorization", `Basic ${Buffer.from(pair).toString("base64")}`);
      } else {
        body.set("client_id", clientId);
        body.set("client_secret", secret);
      }
    }
    const { id_token } = await fetchJson<{ readonly id_token?: unknown }>(token_endpoint, {
      method: "POST",
      headers,
      body,
    });
    if (typeof id_token !== "string") throw new Error("oidc: the token answer has no ID token");
    return JSON.parse(Buffer.from(id_token.split(".")[1] ?? "", "base64url").toString()) as Claims;
  }

  async #discover(): Promise<Discovery> {
    const { issuer } = this.#settings;
    const at = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
    const found = await fetchJson<Discovery>(at);
    if (found.issuer !== issuer)
      throw new Error("oidc: the discovery document names another issuer");
    for (const url of [found.authorization_endpoint, found.token_endpoint])
      if (URL.parse(url)?.protocol !== "https:")
        throw new Error("oidc: the discovery document names an endpoint without https");
    return found;
  }
}

/** The claim `name`, `undefined` for an address that nobody checked: many providers let people type in any. */
export function claimOf(claims: Claims, name: string): unknown {
  if (name === "email" && claims.email_verified !== true) return undefined;
  return Object.hasOwn(claims, name) ? claims[name] : undefined;
}

/** As a form encodes it, which is how RFC 6749 (2.3.1) puts a client's id and secret in Basic. */
const formEncode = (text: string): string => new URLSearchParams({ "": text }).toString().slice(1);

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    // A redirect could leave TLS, or carry the code elsewhere.
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`oidc: ${new URL(url).pathname} answered ${response.status}`);
  return (await response.json()) as T;
}
