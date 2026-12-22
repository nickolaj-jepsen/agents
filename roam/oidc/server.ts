import {
  contribute,
  defineFacet,
  type FacetHost,
  type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
  ConfigFiles,
  configFile,
  PageHeadScripts,
  type PageHeadScript,
  People,
} from "@earendil-works/pi-roam/v1/server";
import {
  SignInFlow,
  type SignInProvider,
  SignInProviders,
  type SignInRoute,
} from "@earendil-works/pi-roam/v1/server/sign-in";
import { MAX_PROVIDERS, type NamedProvider, OidcFile, readProviders, REPORTER } from "./config.ts";
import { messages } from "./messages.ts";
import { Oidc } from "./oidc.ts";
import { signedOutScript, signInPage } from "./page.ts";
import { oidcPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
  self.contribute(ConfigFiles, [OidcFile]);
  contribute(host, REPORTER, (own) => {
    const file = configFile(own, OidcFile);
    const script = own.writable<PageHeadScript>({ source: "", when: "signedOut" });
    own.contribute(PageHeadScripts, script);
    own.on(own.follow(file.attach), ({ value: state }) => {
      const { providers, entries } = readProviders(state);
      script.set({ source: signedOutScript(providers), when: "signedOut" });
      file.report({ generation: state.generation, reporter: REPORTER, entries });
    });
  });
  for (let slot = 0; slot < MAX_PROVIDERS; slot++) serveSlot(host, slot);
});

/** Contributes the file's provider number `slot`, or one without routes while there is none. */
function serveSlot(host: FacetHost<PiRoamPrincipal>, slot: number): void {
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
      provider.set(named === undefined ? idle : providerOf(named));
    });
  });
}

function providerOf(named: NamedProvider): SignInProvider {
  const { name, settings } = named;
  const oidc = new Oidc(settings);
  const post: SignInRoute = async (request, ctx) => {
    const body = (await request.json()) as {
      readonly state?: unknown;
      readonly code?: unknown;
    } | null;
    if (typeof body?.state !== "string" || typeof body.code !== "string")
      return { kind: "json", value: await oidc.start() };
    const subject = await oidc.finish(body.state, body.code);
    if (subject === undefined) return { kind: "error", status: 403 };
    const owner = await (await ctx.get(People, {})).owner({}, ctx);
    const flow = await ctx.get(SignInFlow, {});
    await flow.identify({ provider: name, subject, person: owner.person }, ctx);
    const done = await flow.complete(
      { provider: name, subject, name: owner.name, makes: "none", label: "", kind: "browser" },
      ctx,
    );
    if (done.kind !== "signed-in") return { kind: "error", status: 403 };
    return { kind: "json", value: { token: done.issued.token } };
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
