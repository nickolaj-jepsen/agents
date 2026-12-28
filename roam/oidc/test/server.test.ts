// Signing in, and the file.
import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { type PublicAddressId, PublicAddressKind } from "@earendil-works/pi-roam/v1/public-address";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { readProviders } from "../config.ts";
import {
  asOwner,
  asServer,
  begin,
  check,
  configure,
  eventually,
  get,
  idp,
  KANIDM,
  logged,
  machineOwner,
  PATH,
  pathOf,
  pi,
  post,
  serve,
  statusOf,
  works,
  write,
} from "./harness.ts";

serve();

it("offers nothing without a file", async () => {
  assert.equal((await get(PATH)).status, 404);
  assert.doesNotMatch(await (await get("/")).text(), /fireproof\.oidc/);
});

describe("a sign-in", () => {
  before(() => configure({ idp: KANIDM }));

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
    assert.ok(await works(token));
    assert.equal(idp.asked?.body.get("client_id"), "roam");
    assert.ok(idp.asked?.body.get("code_verifier"));

    assert.equal((await post({ state, code: "code" })).status, 500);
  });

  it("has the provider ask for an account only where the file says so", async () => {
    assert.equal((await begin()).to.searchParams.get("prompt"), null);
    await configure({ idp: { ...KANIDM, chooseAccount: true } });
    assert.equal((await begin()).to.searchParams.get("prompt"), "select_account");
    await configure({ idp: KANIDM });
  });

  it("refuses anyone but the owner", async () => {
    for (const other of ["bob", undefined, ["ann"], "Ann"]) {
      idp.claims = { preferred_username: other };
      const { state } = await begin();
      const answer = await post({ state, code: "code" });
      assert.equal(answer.status, 403, String(other));
      assert.doesNotMatch(await answer.text(), /token/);
    }
  });

  it("refuses a state it never gave, and one that expired", async (t) => {
    const { state } = await begin();
    const [id, , mark] = state.split(".");
    const later = (Date.now() + 60 * 60_000).toString(36);
    for (const forged of ["made-up", "", `${id}.${later}.${mark}`, `${id}.${later}.`])
      assert.equal((await post({ state: forged, code: "code" })).status, 500, forged);
    const now = Date.now();
    t.mock.method(Date, "now", () => now + 11 * 60_000);
    assert.equal((await post({ state, code: "code" })).status, 500);
    assert.equal(idp.asked, undefined);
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
      idp.claims = wrong;
      const { state } = await begin();
      assert.equal((await post({ state, code: "code" })).status, 500);
    });

  it("refuses a discovery document of another issuer, or an endpoint without https", async () => {
    for (const wrong of [
      { issuer: "https://evil.test" },
      { token_endpoint: "http://idp.test/token" },
    ]) {
      // The document is kept a while: a fresh provider asks for it.
      await configure({ idp: { ...KANIDM, title: Object.keys(wrong).join() } });
      idp.discovery = wrong;
      await configure({ idp: KANIDM });
      assert.equal((await post({})).status, 500);
    }
  });

  it("ends a login that others start many of, and asks the provider once for all of them", async () => {
    await configure({ idp: { ...KANIDM, title: "Again" } });
    idp.fetched = 0;
    const { state } = await begin();
    const others = await Promise.all(Array.from({ length: 150 }, () => post({})));
    assert.ok(others.every(({ status }) => status === 200));
    assert.equal(idp.fetched, 1);
    assert.equal((await post({ state, code: "code" })).status, 200);
    await configure({ idp: KANIDM });
  });

  it("ends a login under way when another provider comes before its own in the file", async () => {
    const { state } = await begin();
    const abc = { ...KANIDM, redirectUri: `https://roam.test${pathOf("abc")}` };
    await configure({ abc, idp: KANIDM });
    assert.equal((await post({ state, code: "code" }, pathOf("abc"))).status, 500);
    assert.equal((await post({ state, code: "code" })).status, 200);
    await configure({ idp: KANIDM });
  });

  it("names the browser in the person's list of sign-ins", async () => {
    const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
    const { state } = await begin();
    const agent = { "user-agent": firefox };
    assert.equal((await post({ state, code: "code" }, PATH, agent)).status, 200);
    const { person } = await machineOwner();
    const labels = await asServer(async (ctx) => {
      const { rows } = await ctx.get(SignIns, {});
      return (await rows.ofPersonByLastUse.page({ person }, 100, ctx)).items.map(
        (row) => row.label,
      );
    });
    assert.ok(labels.includes("Firefox · Linux"), labels.join());
  });

  it("says who was refused and where to sign out, and logs why without a value", async () => {
    idp.discovery = { end_session_endpoint: "https://idp.test/logout" };
    await configure({ idp: { ...KANIDM, title: "Again" } });
    idp.claims = { sub: "subject-2", preferred_username: "bob@example.com" };
    const { state } = await begin();
    const answer = await post({ state, code: "code" });
    assert.equal(answer.status, 403);
    assert.deepEqual(await answer.json(), {
      account: "bob@example.com",
      leave: "https://idp.test/logout?client_id=roam",
    });
    const [line, ...more] = logged;
    assert.deepEqual(more, []);
    assert.match(
      line!,
      /refused an account of idp: the file names nothing in .*`preferred_username`/,
    );
    assert.doesNotMatch(line!, /bob/);
    await configure({ idp: KANIDM });
  });

  it("names the provider and the reason in the log when one fails", async () => {
    const reason = async (attempt: () => Promise<Response>) => {
      const before = pi.errors.length;
      assert.equal((await attempt()).status, 500);
      const [failure] = pi.errors.slice(before);
      assert.ok(failure !== undefined && "error" in failure);
      const { error } = failure.error as { error: Error };
      return error.message;
    };
    const finish = async () => {
      const { state } = await begin();
      return post({ state, code: "secret-code" });
    };
    idp.refusal = () => Response.json({ error: "invalid_client" }, { status: 401 });
    assert.match(
      await reason(finish),
      /signing in with idp: .*idp\.test\/token 401 invalid_client/,
    );
    idp.refusal = undefined;
    idp.claims = { aud: "another", exp: 1, sub: undefined };
    assert.match(await reason(finish), /signing in with idp: .*wrong `aud`, `exp`, `sub`/);
    const { state } = await begin();
    const refused = await reason(() => post({ state, error: "login_required" }));
    assert.match(refused, /signing in with idp: the provider answered login_required/);

    await configure({ idp: { ...KANIDM, title: "Again" } });
    idp.down = new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") });
    await configure({ idp: KANIDM });
    assert.match(await reason(() => post({})), /signing in with idp: .*idp\.test.*ECONNREFUSED/);
  });

  it("lets no title out of the page's script", async () => {
    const page = await (await get(PATH)).text();
    assert.equal(page.match(/<\/script>/g)?.length, 1);
  });
});

describe("the file", () => {
  afterEach(() => {
    delete process.env.OIDC_TEST_SECRET;
  });

  it("matches a verified email only, and asks for it", async () => {
    const owner = { claim: "email", value: "ann@example.com" };
    await configure({ idp: { ...KANIDM, owner } });
    assert.equal((await begin()).to.searchParams.get("scope"), "openid profile email");
    for (const [email_verified, status] of [
      [undefined, 403],
      [false, 403],
      [true, 200],
    ] as const) {
      idp.claims = { email: "ann@example.com", email_verified };
      const { state } = await begin();
      assert.equal((await post({ state, code: "code" })).status, status);
    }
  });

  it("reads a secret from a variable or a command, and sends it as the provider asks", async () => {
    process.env.OIDC_TEST_SECRET = "s:1";
    const two = { ...KANIDM, redirectUri: `https://roam.test${pathOf("two")}` };
    await configure({
      idp: { ...KANIDM, clientSecret: "$OIDC_TEST_SECRET" },
      two: { ...two, clientSecret: "!echo printed" },
    });
    let { state } = await begin();
    assert.equal((await post({ state, code: "code" })).status, 200);
    const basic = `Basic ${Buffer.from("roam:s%3A1").toString("base64")}`;
    assert.equal(idp.asked?.headers.get("authorization"), basic);

    idp.discovery = { token_endpoint_auth_methods_supported: ["client_secret_post"] };
    await configure({ two: { ...two, clientSecret: "!echo printed", title: "Again" } });
    ({ state } = await begin(pathOf("two")));
    const done = await post({ state, code: "code" }, pathOf("two"));
    assert.equal(done.status, 200);
    assert.equal(idp.asked?.body.get("client_secret"), "printed");
  });

  it("leaves out an entry that can't be trusted, and drops one that is gone", async () => {
    const at = (name: string) => `https://roam.test/_pi-roam/sign-in/${name}/`;
    await configure({
      good: { ...KANIDM, redirectUri: at("good") },
      plain: { ...KANIDM, redirectUri: at("plain"), clientSecret: "hunter2" },
      http: { ...KANIDM, redirectUri: at("http"), issuer: "http://idp.test" },
      elsewhere: { ...KANIDM, redirectUri: at("good") },
      owner: { ...KANIDM, redirectUri: at("owner") },
      nobody: { ...KANIDM, redirectUri: at("nobody"), owner: undefined },
    });
    assert.equal(await statusOf(pathOf("good")), 200);
    for (const name of ["plain", "http", "elsewhere", "nobody", "idp"])
      assert.equal(await statusOf(pathOf(name)), 404, name);
    const head = await (await get("/")).text();
    assert.match(head, /sign-in\/good\//);
    assert.doesNotMatch(head, /hunter2|sign-in\/plain\//);
  });

  it("keeps the last good file while the new one can't be read", async () => {
    await configure({ idp: KANIDM });
    await write("{ nonsense");
    const { layers } = await check();
    assert.equal(layers.find(({ layer }) => layer === "pi")?.sources[0]?.state, "kept");
    assert.equal(await statusOf(PATH), 200);
  });
});

it("takes nothing from the Pi's own file while the device policy was never read", () => {
  const { providers, followed } = readProviders({
    layers: {
      admin: { kind: "unreadable" },
      pi: { kind: "read", value: { providers: { idp: KANIDM } } },
    },
    problems: [],
  } as unknown as Parameters<typeof readProviders>[0]);
  assert.deepEqual(providers, []);
  assert.equal(followed.lets.size, 0);
  assert.equal(followed.isWhole, false);
});

describe("a config check", () => {
  const said = async () => (await check()).entries.map(({ status, text }) => `${status}: ${text}`);
  const OFFERED = "applied: offered on the signed-out page";

  /** Lets the server be reached at `address`, as Settings does. */
  const allow = (change: { add?: string[]; remove?: string[] }) =>
    asOwner(async (ctx) => {
      const one = await (
        await ctx.get(OneThing, { kind: PublicAddressKind.name })
      ).thing.watch(ctx);
      await one.stop();
      const params = { workspace: PI_WORKSPACE, thing: one.value as PublicAddressId };
      await (await ctx.get(PublicAddressKind.contract, params)).change?.(change, ctx);
    });

  it("says what still stops a sign-in, until it no longer does", async () => {
    idp.down = new TypeError("fetch failed");
    await configure({ idp: { ...KANIDM, clientSecret: "$OIDC_TEST_MISSING" } });
    const [line] = await said();
    assert.match(
      line!,
      /^applied: offered .* but nobody can sign in: the provider can't be reached/,
    );
    assert.match(
      line!,
      /; the client secret's variable is not set; `redirectUri` is not at an address/,
    );
    assert.doesNotMatch(line!, /idp\.test|roam\.test|OIDC_TEST_MISSING/);

    idp.down = undefined;
    await configure({ idp: KANIDM });
    assert.match((await said())[0]!, /but nobody can sign in: `redirectUri` is not at an address/);
    await allow({ add: ["roam.test"] });
    await eventually(said, [OFFERED]);
    await allow({ remove: ["roam.test"] });
  });
});
