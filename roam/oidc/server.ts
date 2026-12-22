import {
  contribute,
  defineFacet,
  type FacetHost,
  type Ctx,
  type PersonId,
  type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
  ConfigFiles,
  configFile,
  PageHeadScripts,
  type PageHeadScript,
  People,
  ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import {
  SignInFlow,
  type SignInProvider,
  SignInProviders,
  SignIns,
  type SignInRoute,
} from "@earendil-works/pi-roam/v1/server/sign-in";
import { MAX_PROVIDERS, type NamedProvider, OidcFile, readProviders, REPORTER } from "./config.ts";
import { messages } from "./messages.ts";
import { type Claims, claimOf, Oidc } from "./oidc.ts";
import { signedOutScript, signInPage } from "./page.ts";
import { Access, groupsOf } from "./people.ts";
import { oidcPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
  self.contribute(ConfigFiles, [OidcFile]);
  let runtime: { readonly value: ServerRuntime } | undefined;
  const access = new Access(() => {
    if (runtime === undefined) throw new Error("oidc: the server is still starting");
    return runtime.value;
  });
  contribute(host, REPORTER, (own) => {
    runtime = own.registry(ServerRuntime);
    const file = configFile(own, OidcFile);
    const script = own.writable<PageHeadScript>({ source: "", when: "signedOut" });
    own.contribute(PageHeadScripts, script);
    own.onLive((ctx) => access.retire(ctx));
    own.on(own.follow(file.attach), async ({ value: state }, ctx) => {
      const { providers, entries } = readProviders(state);
      script.set({ source: signedOutScript(providers), when: "signedOut" });
      file.report({ generation: state.generation, reporter: REPORTER, entries });
      await access.follow(providers, ctx);
    });
  });
  for (let slot = 0; slot < MAX_PROVIDERS; slot++) serveSlot(host, slot, access);
});

/** Contributes the file's provider number `slot`, or one without routes while there is none. */
function serveSlot(host: FacetHost<PiRoamPrincipal>, slot: number, access: Access): void {
  const idle: SignInProvider = {
    name: oidcPlugin.id(`idle-${slot}`),
    title: messages.message("idle"),
    routes: {},
  };
  contribute(host, oidcPlugin.id(`provider-${slot}`), (own) => {
    const provider = own.writable(idle);
    own.contribute(SignInProviders, provider);
    let running = "";
    own.on(own.follow(configFile(own, OidcFile).attach), ({ value: state }) => {
      const named = readProviders(state).providers[slot];
      // An edit elsewhere in the file leaves this one, and the logins under way in it, alone.
      const next = JSON.stringify(named) ?? "";
      if (next === running) return;
      running = next;
      provider.set(named === undefined ? idle : providerOf(named, access));
    });
  });
}

function providerOf(named: NamedProvider, access: Access): SignInProvider {
  const { name, settings } = named;
  const oidc = new Oidc(settings);
  const post: SignInRoute = async (request, ctx) => {
    const body = (await request.json()) as {
      readonly state?: unknown;
      readonly code?: unknown;
    } | null;
    if (typeof body?.state !== "string" || typeof body.code !== "string")
      return { kind: "json", value: await oidc.start() };
    const token = await signIn(named, await oidc.finish(body.state, body.code), access, ctx);
    if (token === undefined) return { kind: "error", status: 403 };
    return { kind: "json", value: { token } };
  };
  return {
    name,
    title: messages.message("provider", settings.title),
    routes: {
      "GET /": async (request) => ({ kind: "html", body: signInPage(named, request.nonce) }),
      "POST /": post,
    },
  };
}

/** Signs in whoever `claims` are, as the machine's owner or as themself: their token, or `undefined`. */
async function signIn(
  { name: provider, settings }: NamedProvider,
  claims: Claims,
  access: Access,
  ctx: Ctx,
): Promise<string | undefined> {
  const { owner, people } = settings;
  const subject = claims.sub;
  const flow = await ctx.get(SignInFlow, {});
  const machineOwner = await (await ctx.get(People, {})).owner({}, ctx);
  const complete = async (as: { name: string; makes: "none" | "person"; groups?: string[] }) => {
    const done = await flow.complete({ provider, subject, label: "", kind: "browser", ...as }, ctx);
    return done.kind === "signed-in" ? done : undefined;
  };
  if (owner !== undefined && claimOf(claims, owner.claim) === owner.value) {
    await flow.identify({ provider, subject, person: machineOwner.person }, ctx);
    return (await complete({ name: machineOwner.name, makes: "none" }))?.issued.token;
  }

  const known: PersonId | null = await flow.personOf({ provider, subject }, ctx);
  // `owner` named them once. As the machine's owner they would keep every power, whatever their groups.
  if (known === machineOwner.person) return undefined;
  const values = people === undefined ? [] : [claimOf(claims, people.claim)].flat();
  const groups =
    people === undefined
      ? []
      : groupsOf(
          people,
          values.filter((value) => typeof value === "string"),
        );
  if (groups.length === 0) {
    if (known !== null) await access.shutOut(provider, known, ctx);
    return undefined;
  }
  const done = await complete({ name: nameOf(claims), makes: "person", groups });
  if (done === undefined) return undefined;
  try {
    await access.admit(provider, done.person, ctx);
  } catch (error) {
    const { signIn } = done.issued;
    await (await ctx.get(SignIns, {})).revoke({ person: done.person, signIn }, ctx);
    throw error;
  }
  return done.issued.token;
}

/** What to call someone new. They can change it. */
function nameOf(claims: Claims): string {
  for (const claim of ["name", "preferred_username", "email"]) {
    const value = claims[claim];
    if (typeof value === "string" && value.trim() !== "") return value.trim().slice(0, 200);
  }
  return claims.sub.slice(0, 200);
}
