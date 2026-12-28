// The authorization code flow with PKCE, for one provider.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NamedProvider, ProviderSettings } from "./config.ts";
import { readSecret } from "./secret.ts";

type Discovery = {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  readonly token_endpoint_auth_methods_supported?: readonly string[];
  readonly end_session_endpoint?: unknown;
};
export type Claims = Readonly<Record<string, unknown>> & { readonly sub: string };

const LOGIN_MS = 10 * 60_000;
const DISCOVERY_MS = 10 * 60_000;
/** How far this server's clock may be ahead of the provider's. */
const SKEW_MS = 60_000;
const MAX_USED = 1000;
const KEY = randomBytes(32);

/** What went wrong at the provider: `plain` quotes nothing, for a config report, and `detail` goes to the log only. */
class ProviderError extends Error {
  readonly plain: string;
  constructor(plain: string, detail?: string) {
    super(detail === undefined ? plain : `${plain} (${detail})`);
    this.plain = plain;
  }
}

export class Oidc {
  readonly #name: string;
  readonly #settings: ProviderSettings;
  /** The same for the same entry, which gets another `Oidc` when one before it in the file comes or goes. */
  readonly #key: Buffer;
  /** Logins that ended, the oldest first. A provider takes a code once too, so forgetting the oldest is safe. */
  readonly #used = new Set<string>();
  #found: { readonly until: number; readonly discovery: Promise<Discovery> } | undefined;

  constructor({ name, settings }: NamedProvider) {
    this.#name = name;
    this.#settings = settings;
    this.#key = createHmac("sha256", KEY).update(JSON.stringify({ name, settings })).digest();
  }

  /** Starts a login: where the browser goes, and the `state` it has to come back with. */
  start(): Promise<{ readonly to: string; readonly state: string }> {
    return this.#named(async () => {
      const { authorization_endpoint } = await this.#discover();
      const id = `${randomBytes(16).toString("base64url")}.${(Date.now() + LOGIN_MS).toString(36)}`;
      const state = `${id}.${this.#derive("state", id)}`;
      const to = new URL(authorization_endpoint);
      const { owner, people, scopes = [], chooseAccount } = this.#settings;
      const email = [owner?.claim, people?.claim].includes("email") ? ["email"] : [];
      const query = {
        response_type: "code",
        client_id: this.#settings.clientId,
        redirect_uri: this.#settings.redirectUri,
        scope: [...new Set(["openid", "profile", ...email, ...scopes])].join(" "),
        state,
        nonce: this.#derive("nonce", id),
        code_challenge: createHash("sha256")
          .update(this.#derive("verifier", id))
          .digest("base64url"),
        code_challenge_method: "S256",
        // A provider may refuse a prompt it doesn't know, so it is asked only where the file says so.
        ...(chooseAccount === true ? { prompt: "select_account" } : {}),
      };
      for (const [key, value] of Object.entries(query)) to.searchParams.set(key, value);
      return { to: to.href, state };
    });
  }

  /** Ends the login `state` with its `code`: what the provider says of whoever signed in. */
  finish(state: string, code: string): Promise<Claims> {
    return this.#named(async () => {
      const id = this.#take(state);
      const claims = await this.#redeem(code, this.#derive("verifier", id));
      const { issuer, clientId } = this.#settings;
      const now = Date.now();
      const wrong = Object.entries({
        iss: claims.iss === issuer,
        aud: [claims.aud].flat().includes(clientId),
        azp: claims.azp === undefined || claims.azp === clientId,
        exp: typeof claims.exp === "number" && claims.exp * 1000 + SKEW_MS > now,
        nonce: claims.nonce === this.#derive("nonce", id),
        sub: typeof claims.sub === "string" && claims.sub !== "",
      })
        .filter(([, isRight]) => !isRight)
        .map(([claim]) => `\`${claim}\``);
      if (wrong.length > 0)
        throw new Error(
          `the ID token is not for this login: wrong ${wrong.join(", ")}; this server's clock says ${new Date(now).toISOString()}`,
        );
      return claims;
    });
  }

  /** Ends the login `state` that the provider sent back with `error` and no code. Always throws, for the log. */
  refuse(state: string, error: string): Promise<never> {
    return this.#named(async () => {
      this.#take(state);
      throw new Error(`the provider answered ${codeOf(error) ?? "an error"}`);
    });
  }

  /** Where someone signs out at the provider, to come back with another account. */
  async signOutUrl(): Promise<string> {
    const { issuer, clientId } = this.#settings;
    const { end_session_endpoint: end } = await this.#discover();
    const to = typeof end === "string" ? URL.parse(end) : null;
    if (to?.protocol !== "https:") return new URL(issuer).origin;
    to.searchParams.set("client_id", clientId);
    return to.href;
  }

  /** Why the client's secret can't be read, or `undefined`. It quotes nothing. */
  async secretProblem(): Promise<string | undefined> {
    const { clientSecret } = this.#settings;
    if (clientSecret === undefined) return undefined;
    return readSecret(clientSecret).then(
      () => undefined,
      (error: Error) => error.message,
    );
  }

  /** Why the provider's discovery document is no use, or `undefined`. It quotes nothing. */
  async discoveryProblem(): Promise<string | undefined> {
    return this.#discover().then(
      () => undefined,
      (error) => (error instanceof ProviderError ? error.plain : "the provider's answer is no use"),
    );
  }

  /**
   * A text only this server can make from a login's `id`. A login's nonce and PKCE verifier are two of them, so nothing
   * is kept of one under way, and nobody pushes another's out by starting many.
   */
  #derive(what: "state" | "nonce" | "verifier", id: string): string {
    return createHmac("sha256", this.#key).update(`${what} ${id}`).digest("base64url");
  }

  /** The id of the login `state` is of, which is over from here on. */
  #take(state: string): string {
    const end = state.lastIndexOf(".");
    const id = state.slice(0, end);
    const mark = Buffer.from(state.slice(end + 1));
    const right = Buffer.from(this.#derive("state", id));
    if (mark.length !== right.length || !timingSafeEqual(mark, right))
      throw new Error(
        "a login that did not start here, or before a restart or an edit of the file",
      );
    if (Number.parseInt(id.slice(id.indexOf(".") + 1), 36) <= Date.now())
      throw new Error("a login that took too long");
    if (this.#used.has(id)) throw new Error("a login that ended before");
    this.#used.add(id);
    for (const oldest of this.#used) {
      if (this.#used.size <= MAX_USED) break;
      this.#used.delete(oldest);
    }
    return id;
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
    if (typeof id_token !== "string") throw new Error("the token answer has no ID token");
    return JSON.parse(Buffer.from(id_token.split(".")[1] ?? "", "base64url").toString()) as Claims;
  }

  /** The provider's discovery document, asked for once in a while: anyone may start a login. */
  #discover(): Promise<Discovery> {
    if (this.#found !== undefined && this.#found.until > Date.now()) return this.#found.discovery;
    const found = { until: Date.now() + DISCOVERY_MS, discovery: this.#fetchDiscovery() };
    this.#found = found;
    found.discovery.catch(() => {
      if (this.#found === found) this.#found = undefined;
    });
    return found.discovery;
  }

  async #fetchDiscovery(): Promise<Discovery> {
    const { issuer } = this.#settings;
    const at = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
    const found = await fetchJson<Discovery>(at);
    if (found.issuer !== issuer)
      throw new ProviderError(
        "the provider's discovery document names another `issuer`",
        String(found.issuer),
      );
    for (const url of [found.authorization_endpoint, found.token_endpoint])
      if (URL.parse(url)?.protocol !== "https:")
        throw new ProviderError(
          "the provider's discovery document names an endpoint without https",
        );
    return found;
  }

  /** Runs `work`, whose failure then says which provider it was with. */
  async #named<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      throw new Error(`fireproof.oidc: signing in with ${this.#name}: ${text}`, { cause: error });
    }
  }
}

/** The claim `name`, `undefined` for an address that nobody checked: many providers let people type in any. */
export function claimOf(claims: Claims, name: string): unknown {
  if (name === "email" && claims.email_verified !== true) return undefined;
  return Object.hasOwn(claims, name) ? claims[name] : undefined;
}

/** As a form encodes it, which is how RFC 6749 (2.3.1) puts a client's id and secret in Basic. */
const formEncode = (text: string): string => new URLSearchParams({ "": text }).toString().slice(1);

/** An error code as OAuth writes one, `undefined` for anything else: it goes to the log. */
const codeOf = (error: unknown): string | undefined =>
  typeof error === "string" && /^[\w.-]{1,60}$/.test(error) ? error : undefined;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const { host, pathname } = new URL(url);
  const response = await fetch(url, {
    ...init,
    // A redirect could leave TLS, or carry the code elsewhere.
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  }).catch((error: Error & { cause?: Error & { code?: string } }) => {
    // Fetch says only that it failed; why is in its cause.
    const why = [error.message, error.cause?.code, error.cause?.message].filter(Boolean).join(": ");
    throw new ProviderError("the provider can't be reached", `${host}: ${why}`);
  });
  const answer = (await response.json().catch(() => undefined)) as
    | (T & { readonly error?: unknown })
    | undefined;
  const at = `${host}${pathname}`;
  if (!response.ok)
    throw new ProviderError(
      "the provider answered with an error",
      [at, response.status, codeOf(answer?.error)].filter(Boolean).join(" "),
    );
  if (typeof answer !== "object" || answer === null)
    throw new ProviderError("the provider's answer is no JSON object", at);
  return answer;
}
