// A real Roam server in this process, and a provider that stands in for the network.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, mock } from "node:test";
import { fileURLToPath } from "node:url";
import {
  AllPeople,
  BACKGROUND_CONTEXT as context,
  type Ctx,
  NO_THING,
  type PersonId,
  type PiRoamPrincipal,
  ShareList,
} from "@earendil-works/pi-roam/v1";
import { People, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";

export { context };
export const DAY = 24 * 60 * 60_000;
export const ISSUER = "https://idp.test/oidc";
export const pathOf = (name: string): string => `/_pi-roam/sign-in/${name}/`;
export const PATH = pathOf("idp");
export const KANIDM = {
  title: "Test </script> IdP",
  issuer: ISSUER,
  clientId: "roam",
  redirectUri: `https://roam.test${PATH}`,
  owner: { claim: "preferred_username", value: "ann" },
};
export const ROLES = {
  owner: ["owners"],
  admin: ["admins"],
  editor: ["editors"],
  participant: ["participants"],
  viewer: ["viewers"],
  member: ["members"],
};
export const people = (roles: Record<string, string[]>, more = {}) => ({
  idp: { ...KANIDM, people: { claim: "groups", roles, ...more } },
});

const GOOD = {
  /** What the ID token holds, over what a good one does. */
  claims: {} as Record<string, unknown>,
  /** What the discovery document holds, over what a good one does. */
  discovery: {} as Record<string, unknown>,
  /** What fetching it fails with. */
  down: undefined as Error | undefined,
  /** What happens before the token endpoint answers. */
  meanwhile: undefined as (() => Promise<void>) | undefined,
  /** What the token endpoint answers, in place of an ID token. */
  refusal: undefined as (() => Response) | undefined,
  /** How often the discovery document was fetched. */
  fetched: 0,
  /** The last request for a token. */
  asked: undefined as { readonly headers: Headers; readonly body: URLSearchParams } | undefined,
  /** The nonce of the last login that `begin` started. */
  nonce: "",
};
/** The provider, good again before each test. */
export const idp = { ...GOOD };

const real = globalThis.fetch;
const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The provider, in place of the network. Everything else goes through. */
async function network(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (url === `${ISSUER}/.well-known/openid-configuration`) {
    idp.fetched++;
    if (idp.down !== undefined) throw idp.down;
    return Response.json({
      issuer: ISSUER,
      authorization_endpoint: "https://idp.test/authorize?tenant=1",
      token_endpoint: "https://idp.test/token",
      ...idp.discovery,
    });
  }
  if (url === "https://idp.test/token") {
    idp.asked = { headers: new Headers(init?.headers), body: init?.body as URLSearchParams };
    await idp.meanwhile?.();
    if (idp.refusal !== undefined) return idp.refusal();
    const token = {
      iss: ISSUER,
      aud: "roam",
      exp: Date.now() / 1000 + 60,
      sub: "subject-1",
      nonce: idp.nonce,
      preferred_username: "ann",
      ...idp.claims,
    };
    return Response.json({ id_token: `${segment({ alg: "none" })}.${segment(token)}.` });
  }
  return real(input, init);
}

export let pi: TestServer;
/** What the plugin wrote to the log. */
export const logged: string[] = [];

/** Runs a server with the plugin for this file's tests. */
export function serve(): void {
  before(async () => {
    pi = await testServer({ plugins: [fileURLToPath(new URL("../", import.meta.url))] }, context);
    mock.method(globalThis, "fetch", network);
    const { error } = console;
    mock.method(console, "error", (...parts: unknown[]) => {
      const line = parts.map(String).join(" ");
      if (line.includes("fireproof.oidc")) logged.push(line);
      else error(...parts);
    });
  });
  after(async () => {
    mock.restoreAll();
    await pi.close(context);
  });
  beforeEach(() => {
    Object.assign(idp, GOOD);
    logged.length = 0;
  });
}

export const url = (path: string): string => `http://127.0.0.1:${pi.port}${path}`;
export const get = (path: string, headers = {}): Promise<Response> => real(url(path), { headers });
export const statusOf = async (path: string): Promise<number> => (await get(path)).status;
export const post = (body: unknown, path = PATH, headers = {}): Promise<Response> =>
  real(url(path), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

export const write = async (text: string): Promise<void> => {
  await mkdir(pi.dataDir, { recursive: true });
  await writeFile(join(pi.dataDir, "fireproof.oidc.json"), text);
};
export const fileOf = (providers: unknown): string => JSON.stringify({ providers });

/** What `pi-roam config check` says of the plugin's file, once the plugin followed it. */
export async function check() {
  const { value } = await pi.host.registry(ServerRuntime, context);
  const { files, checked } = await value.config.check(context);
  const file = files.find(({ name }) => name === "fireproof.oidc.json");
  assert.ok(checked && file !== undefined, "the plugin never followed its file");
  return file;
}

/** Writes the file and waits until the plugin follows it. */
export async function configure(providers: unknown): Promise<void> {
  await write(fileOf(providers));
  await check();
}

/** Starts the server again, the file changed to `providers` while it was stopped. */
export async function restart(text?: string): Promise<void> {
  await pi.stop(context);
  if (text !== undefined) await write(text);
  pi = await pi.restart(context);
  await check();
}

export async function begin(path = PATH): Promise<{ readonly to: URL; readonly state: string }> {
  const { to, state } = (await (await post({}, path)).json()) as { to: string; state: string };
  idp.nonce = new URL(to).searchParams.get("nonce")!;
  return { to: new URL(to), state };
}

/** Signs `sub` in with `groups`: the status, and the token they got. */
export async function enter(
  sub: string,
  groups?: unknown,
  path = PATH,
): Promise<{ status: number; token?: string }> {
  idp.claims = { sub, name: sub, preferred_username: sub, groups };
  const { state } = await begin(path);
  const answer = await post({ state, code: "code" }, path);
  if (answer.status !== 200) return { status: answer.status };
  return { status: 200, ...((await answer.json()) as { token: string }) };
}

/** Whether `token` still signs someone in. */
export const works = async (token: string | undefined): Promise<boolean> =>
  (await get("/_pi-roam/signed-in", { authorization: `Bearer ${token}` })).status === 200;

export const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
  pi.host.root(fn, context);
export const as = <T>(
  { person, name }: { readonly person: PersonId; readonly name: string },
  fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> => pi.host.root(fn, context, { principal: { kind: "person", person, name } });
export const machineOwner = () =>
  asServer(async (ctx) => (await ctx.get(People, {})).owner({}, ctx));
export const asOwner = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
  as(await machineOwner(), fn);

/** What Roam's Share rows call each group's role in Global. */
export const shared = () =>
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
export const everyone = () =>
  asOwner(async (ctx) => {
    const watch = await (await ctx.get(AllPeople, {})).list.watch(ctx);
    await watch.stop();
    return watch.value.rows;
  });
export const find = async (name: string) => (await everyone()).find((row) => row.name === name);

/** Makes a device link as `who`: its token, which nobody used yet. */
export async function linkOf(who: {
  readonly person: PersonId;
  readonly name: string;
}): Promise<string> {
  const { url: link } = await as(who, async (ctx) =>
    (await ctx.get(MySignIns, {})).linkDevice({ origin: `http://127.0.0.1:${pi.port}` }, ctx),
  );
  return new URL(link).hash.slice(1);
}
/** Signs a device in with a link's token. */
export async function follow(link: string): Promise<{ status: number; token?: string }> {
  const answer = await post({ token: link }, pathOf("link"));
  if (answer.status !== 200) return { status: answer.status };
  return { status: 200, ...((await answer.json()) as { token: string }) };
}

/** Waits until `ask` answers `want`. */
export async function eventually<T>(ask: () => Promise<T>, want: T): Promise<void> {
  for (let tries = 0; tries < 200; tries++) {
    try {
      return assert.deepEqual(await ask(), want);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  assert.deepEqual(await ask(), want);
}
