// Sign-ins against a real Roam server in this process and a provider that stands in for the network.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";

const ISSUER = "https://idp.test/oidc";
const PATH = "/_pi-roam/sign-in/idp/";
const KANIDM = {
  title: "Test </script> IdP",
  issuer: ISSUER,
  clientId: "roam",
  redirectUri: `https://roam.test${PATH}`,
  owner: { claim: "preferred_username", value: "ann" },
};

type Asked = { readonly headers: Headers; readonly body: URLSearchParams };

let pi: TestServer;
/** What the provider answers with, over what a good answer holds. */
let claims: Record<string, unknown>;
let discovery: Record<string, unknown>;
let nonce: string;
let asked: Asked | undefined;
const real = globalThis.fetch;

const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The provider, in place of the network. Everything else goes through. */
async function network(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (url === `${ISSUER}/.well-known/openid-configuration`)
    return Response.json({
      issuer: ISSUER,
      authorization_endpoint: "https://idp.test/authorize?tenant=1",
      token_endpoint: "https://idp.test/token",
      ...discovery,
    });
  if (url === "https://idp.test/token") {
    asked = { headers: new Headers(init?.headers), body: init?.body as URLSearchParams };
    const token = {
      iss: ISSUER,
      aud: "roam",
      exp: Date.now() / 1000 + 60,
      sub: "subject-1",
      nonce,
      preferred_username: "ann",
      ...claims,
    };
    return Response.json({ id_token: `${segment({ alg: "none" })}.${segment(token)}.` });
  }
  return real(input, init);
}

const url = (path: string) => `http://127.0.0.1:${pi.port}${path}`;
const post = (body: unknown, path = PATH) =>
  real(url(path), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** Writes the file and waits until the plugin follows it: `done` answers whether it does. */
async function configure(providers: unknown, done: () => Promise<boolean>): Promise<void> {
  await mkdir(pi.dataDir, { recursive: true });
  await writeFile(join(pi.dataDir, "fireproof.oidc.json"), JSON.stringify({ providers }));
  for (let tries = 0; tries < 200; tries++) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail("the plugin never followed its file");
}
const served =
  (path: string, status = 200) =>
  async () =>
    (await real(url(path))).status === status;

async function begin(): Promise<{ readonly to: URL; readonly state: string }> {
  const { to, state } = (await (await post({})).json()) as { to: string; state: string };
  nonce = new URL(to).searchParams.get("nonce")!;
  return { to: new URL(to), state };
}

before(async () => {
  pi = await testServer({ plugins: [fileURLToPath(new URL("../", import.meta.url))] }, context);
  mock.method(globalThis, "fetch", network);
});
after(async () => {
  mock.restoreAll();
  await pi.close(context);
});
beforeEach(() => {
  claims = {};
  discovery = {};
  asked = undefined;
});

it("offers nothing without a file", async () => {
  assert.equal((await real(url(PATH))).status, 404);
  assert.doesNotMatch(await (await real(url("/"))).text(), /fireproof\.oidc/);
});

describe("a sign-in", () => {
  before(() => configure({ idp: KANIDM }, served(PATH)));

  it("signs the owner in, once per login", async () => {
    const { to, state } = await begin();
    assert.equal(`${to.origin}${to.pathname}`, "https://idp.test/authorize");
    const query = Object.fromEntries(to.searchParams);
    assert.equal(query.tenant, "1");
    assert.equal(query.redirect_uri, KANIDM.redirectUri);
    assert.equal(query.scope, "openid profile");
    assert.equal(query.code_challenge_method, "S256");

    const answer = await post({ state, code: "code" });
    assert.equal(answer.status, 200);
    const { token } = (await answer.json()) as { token: string };
    const signedIn = await real(url("/_pi-roam/signed-in"), {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(signedIn.status, 200);
    assert.equal(asked?.body.get("client_id"), "roam");
    assert.ok(asked?.body.get("code_verifier"));

    assert.equal((await post({ state, code: "code" })).status, 500);
  });

  it("refuses anyone but the owner", async () => {
    for (const other of ["bob", undefined, ["ann"], "Ann"]) {
      claims = { preferred_username: other };
      const { state } = await begin();
      const answer = await post({ state, code: "code" });
      assert.equal(answer.status, 403, String(other));
      assert.doesNotMatch(await answer.text(), /token/);
    }
  });

  it("refuses a state it never gave, and one that expired", async (t) => {
    assert.equal((await post({ state: "made-up", code: "code" })).status, 500);
    const { state } = await begin();
    const now = Date.now();
    t.mock.method(Date, "now", () => now + 11 * 60_000);
    assert.equal((await post({ state, code: "code" })).status, 500);
    assert.equal(asked, undefined);
  });

  for (const [what, wrong] of Object.entries({
    nonce: { nonce: "another" },
    issuer: { iss: "https://evil.test" },
    audience: { aud: "another" },
    "authorized party": { aud: ["roam", "another"], azp: "another" },
    expiry: { exp: 1 },
    subject: { sub: undefined },
  }))
    it(`refuses an ID token with the wrong ${what}`, async () => {
      claims = wrong;
      const { state } = await begin();
      assert.equal((await post({ state, code: "code" })).status, 500);
    });

  it("refuses a discovery document of another issuer, or an endpoint without https", async () => {
    for (const wrong of [
      { issuer: "https://evil.test" },
      { token_endpoint: "http://idp.test/token" },
    ]) {
      discovery = wrong;
      assert.equal((await post({})).status, 500);
    }
  });

  it("lets no title out of the page's script", async () => {
    const page = await (await real(url(PATH))).text();
    assert.equal(page.match(/<\/script>/g)?.length, 1);
  });
});

describe("the file", () => {
  afterEach(() => {
    delete process.env.OIDC_TEST_SECRET;
  });

  it("matches a verified email only, and asks for it", async () => {
    const owner = { claim: "email", value: "ann@example.com" };
    await configure(
      { idp: { ...KANIDM, owner } },
      async () => (await begin()).to.searchParams.get("scope") === "openid profile email",
    );
    for (const [email_verified, status] of [
      [undefined, 403],
      [false, 403],
      [true, 200],
    ] as const) {
      claims = { email: "ann@example.com", email_verified };
      const { state } = await begin();
      assert.equal((await post({ state, code: "code" })).status, status);
    }
  });

  it("reads a secret from a variable or a command, and sends it as the provider asks", async () => {
    process.env.OIDC_TEST_SECRET = "s:1";
    const two = { ...KANIDM, redirectUri: "https://roam.test/_pi-roam/sign-in/two/" };
    await configure(
      {
        idp: { ...KANIDM, clientSecret: "$OIDC_TEST_SECRET" },
        two: { ...two, clientSecret: "!echo printed" },
      },
      served("/_pi-roam/sign-in/two/"),
    );
    let { state } = await begin();
    assert.equal((await post({ state, code: "code" })).status, 200);
    const basic = `Basic ${Buffer.from("roam:s%3A1").toString("base64")}`;
    assert.equal(asked?.headers.get("authorization"), basic);

    discovery = { token_endpoint_auth_methods_supported: ["client_secret_post"] };
    const started = await post({}, "/_pi-roam/sign-in/two/");
    const login = (await started.json()) as { to: string; state: string };
    nonce = new URL(login.to).searchParams.get("nonce")!;
    ({ state } = login);
    const done = await post({ state, code: "code" }, "/_pi-roam/sign-in/two/");
    assert.equal(done.status, 200);
    assert.equal(asked?.body.get("client_secret"), "printed");
  });

  it("leaves out an entry that can't be trusted, and drops one that is gone", async () => {
    const at = (name: string) => `https://roam.test/_pi-roam/sign-in/${name}/`;
    await configure(
      {
        good: { ...KANIDM, redirectUri: at("good") },
        plain: { ...KANIDM, redirectUri: at("plain"), clientSecret: "hunter2" },
        http: { ...KANIDM, redirectUri: at("http"), issuer: "http://idp.test" },
        elsewhere: { ...KANIDM, redirectUri: at("good") },
        owner: { ...KANIDM, redirectUri: at("owner") },
      },
      served("/_pi-roam/sign-in/good/"),
    );
    for (const name of ["plain", "http", "elsewhere", "idp"])
      assert.equal((await real(url(`/_pi-roam/sign-in/${name}/`))).status, 404, name);
    const head = await (await real(url("/"))).text();
    assert.match(head, /sign-in\/good\//);
    assert.doesNotMatch(head, /hunter2|sign-in\/plain\//);
  });

  it("keeps the last good file while the new one can't be read", async () => {
    const good = "/_pi-roam/sign-in/good/";
    await writeFile(join(pi.dataDir, "fireproof.oidc.json"), "{ nonsense");
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.equal((await real(url(good))).status, 200);
  });
});
