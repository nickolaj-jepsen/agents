// Sign-ins against a real Roam server in this process and a provider that stands in for the network.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import {
  AllPeople,
  BACKGROUND_CONTEXT as context,
  type Ctx,
  NO_THING,
  type PiRoamPrincipal,
  ShareList,
} from "@earendil-works/pi-roam/v1";
import { People, Things } from "@earendil-works/pi-roam/v1/server";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Access } from "../people.ts";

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

describe("people", () => {
  const ROLES = {
    owner: ["owners"],
    admin: ["admins"],
    editor: ["editors"],
    participant: ["participants"],
    viewer: ["viewers"],
    member: ["members"],
  };
  const people = (roles: Record<string, string[]>, more = {}) => ({
    idp: { ...KANIDM, people: { claim: "groups", roles, ...more } },
  });
  /** What Roam's Share rows call each group's role in Global. */
  const shared = () =>
    asOwner(async (ctx) => {
      const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
      const share = await ctx.get(ShareList, { workspace, thing: NO_THING });
      const watch = await share.list.watch(ctx);
      await watch.stop();
      return Object.fromEntries(
        watch.value.rows
          .filter(({ party }) => party.kind === "group")
          .map((row) => [row.name, row.role]),
      );
    });
  const everyone = () =>
    asOwner(async (ctx) => {
      const watch = await (await ctx.get(AllPeople, {})).list.watch(ctx);
      await watch.stop();
      return watch.value.rows;
    });
  const find = async (name: string) => (await everyone()).find((row) => row.name === name);
  async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
    const owner = await pi.host.root(
      async (ctx) => (await ctx.get(People, {})).owner({}, ctx),
      context,
    );
    return pi.host.root(fn, context, { principal: { kind: "person", ...owner } });
  }
  /** Signs `sub` in with `groups`: the status, and whether the token they got works. */
  async function enter(sub: string, groups: unknown): Promise<{ status: number; token?: string }> {
    claims = { sub, name: sub, preferred_username: sub, groups };
    const { state } = await begin();
    const answer = await post({ state, code: "code" });
    if (answer.status !== 200) return { status: answer.status };
    return { status: 200, ...((await answer.json()) as { token: string }) };
  }
  const works = async (token: string | undefined) =>
    (await real(url("/_pi-roam/signed-in"), { headers: { authorization: `Bearer ${token}` } }))
      .status === 200;
  /** Waits until `ask` answers `want`: the file is followed in the background. */
  async function eventually<T>(ask: () => Promise<T>, want: T): Promise<void> {
    for (let tries = 0; tries < 200; tries++) {
      try {
        return assert.deepEqual(await ask(), want);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    assert.deepEqual(await ask(), want);
  }

  before(async () => {
    await configure({}, served(PATH, 404));
    await configure(people(ROLES), served(PATH));
  });

  it("gives each group its role in Global, and a member none", async () => {
    for (const group of Object.values(ROLES).flat()) {
      const { status, token } = await enter(`one-of-${group}`, [group, "unheard-of"]);
      assert.equal(status, 200, group);
      assert.ok(await works(token), group);
      assert.equal((await find(`one-of-${group}`))?.owner, group === "owners", group);
    }
    assert.deepEqual(await shared(), {
      admins: "admin",
      editors: "editor",
      participants: "participant",
      viewers: "viewer",
    });
  });

  it("keeps each of them apart from the machine's owner, and from a second sign-in's", async () => {
    await enter("one-of-owners", "owners");
    const rows = await everyone();
    assert.equal(rows.filter(({ machineOwner }) => machineOwner).length, 1);
    assert.equal(rows.filter(({ name }) => name === "one-of-owners").length, 1);
    assert.equal(rows.find(({ name }) => name === "one-of-owners")?.machineOwner, false);
  });

  it("refuses whoever has no group that the file names", async () => {
    for (const groups of [undefined, [], ["unheard-of"], [["owners"]], { owners: true }, 1])
      assert.equal((await enter("stranger", groups)).status, 403, JSON.stringify(groups));
    assert.equal(await find("stranger"), undefined);
  });

  it("follows a person's groups at each sign-in", async () => {
    assert.equal((await enter("kim", ["owners", "viewers"])).status, 200);
    assert.equal((await find("kim"))?.owner, true);
    assert.equal((await enter("kim", ["viewers"])).status, 200);
    assert.equal((await find("kim"))?.owner, false);
  });

  it("ends every sign-in of someone who lost their last group", async () => {
    const { token } = await enter("lee", ["owners"]);
    assert.ok(await works(token));
    assert.equal((await enter("lee", ["unheard-of"])).status, 403);
    assert.equal(await works(token), false);
    assert.equal((await find("lee"))?.owner, false);
  });

  it("never lets who once was `owner` in as the machine's owner by a group", async () => {
    assert.equal((await enter("ann", undefined)).status, 200);
    const { owner: _, ...rest } = people(ROLES).idp;
    await configure({ idp: rest }, async () => (await enter("ann", ["viewers"])).status === 403);
    assert.equal((await enter("ann", ["owners"])).status, 403);
    await configure(people(ROLES), async () => (await enter("ann", undefined)).status === 200);
  });

  it("sets the roles again when the file changes, also for those signed in", async () => {
    const { token } = await enter("max", ["owners"]);
    const roles = { editor: ["viewers"], viewer: ["owners"] };
    await configure(people(roles), served(PATH));
    await eventually(async () => (await find("max"))?.owner, false);
    await eventually(shared, { viewers: "editor", owners: "viewer" });
    assert.ok(await works(token));

    await configure({ idp: KANIDM }, served(PATH));
    await eventually(shared, {});
    assert.equal(await works(token), false);
    await configure(people(ROLES), served(PATH));
    await eventually(async () => (await find("max"))?.owner, true);
    await configure({}, served(PATH, 404));
    await eventually(async () => (await find("max"))?.owner, false);
  });

  it("asks for the scopes the file adds", async () => {
    const idp = { ...people(ROLES).idp, scopes: ["groups", "openid"] };
    await configure(
      { idp },
      async () =>
        (await served(PATH)()) &&
        (await begin()).to.searchParams.get("scope") === "openid profile groups",
    );
  });

  it("ends sign-ins that are older than the file allows, but not the machine owner's", async (t) => {
    await configure(people(ROLES, { signInDays: 2 }), served(PATH));
    const { token } = await enter("old", ["viewers"]);
    const ann = await enter("ann", undefined);
    const access = new Access(() => pi);
    const { roles, claim } = people(ROLES).idp.people;
    const settings = { ...KANIDM, people: { claim, roles, signInDays: 2 } };
    await access.follow([{ name: "idp", settings }], context);
    const now = Date.now();
    await access.retireOnce(context);
    assert.ok(await works(token));
    t.mock.method(Date, "now", () => now + 2.1 * 24 * 60 * 60_000);
    await access.retireOnce(context);
    assert.equal(await works(token), false);
    assert.ok(await works(ann.token));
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
        nobody: { ...KANIDM, redirectUri: at("nobody"), owner: undefined },
      },
      served("/_pi-roam/sign-in/good/"),
    );
    for (const name of ["plain", "http", "elsewhere", "nobody", "idp"])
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
