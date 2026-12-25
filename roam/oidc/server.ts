import {
  contribute,
  type Ctx,
  defineFacet,
  type FacetHost,
  type JsonValue,
  type PersonId,
  type PiRoamPrincipal,
  reportError,
  type StoreSelf,
  sleep,
} from "@earendil-works/pi-roam/v1";
import {
  type ConfigEntryReport,
  ConfigFiles,
  type ConfigGeneration,
  configFile,
  Http,
  PageHeadScripts,
  type PageHeadScript,
  People,
} from "@earendil-works/pi-roam/v1/server";
import {
  SignInFlow,
  type SignInProvider,
  SignInProviders,
  SignIns,
  type SignInRoute,
} from "@earendil-works/pi-roam/v1/server/sign-in";
import { browserLabel } from "./browser.ts";
import {
  ACCESS,
  MAX_PROVIDERS,
  type NamedProvider,
  OidcFile,
  pointerOf,
  readProviders,
  REPORTER,
} from "./config.ts";
import { messages } from "./messages.ts";
import { type Claims, claimOf, Oidc } from "./oidc.ts";
import { signedOutScript, signInPage } from "./page.ts";
import { Access, DAY_MS, groupsOf, signInDaysOf } from "./people.ts";
import { oidcPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
  self.contribute(ConfigFiles, [OidcFile]);
  let access: Access | undefined;
  contribute(host, ACCESS, (own) => {
    const keeper = new Access(own);
    access = keeper;
    const script = own.writable<PageHeadScript>({ source: "", when: "signedOut" });
    own.contribute(PageHeadScripts, script);
    const file = configFile(own, OidcFile);
    own.on(own.follow(file.attach), async ({ value: state }, ctx) => {
      const { providers, followed } = readProviders(state);
      script.set({ source: signedOutScript(providers), when: "signedOut" });
      await keeper.follow(followed, ctx);
      file.report({ generation: state.generation, reporter: ACCESS, entries: [] });
    });
  });
  contribute(host, REPORTER, reportFile);
  for (let slot = 0; slot < MAX_PROVIDERS; slot++)
    serveSlot(host, slot, () => {
      if (access === undefined) throw new Error("oidc: the server is still starting");
      return access;
    });
});

/** Tells `pi-roam config check` which providers are offered, and what would still stop a sign-in with one. */
function reportFile(own: StoreSelf<PiRoamPrincipal>): void {
  type Offered = {
    readonly oidc: Oidc;
    readonly address: string;
    secret: string | undefined;
    discovery: string | undefined;
  };
  const file = configFile(own, OidcFile);
  const router = own.registry(Http);
  let generation: ConfigGeneration | undefined;
  let entries: readonly ConfigEntryReport[] = [];
  /** The offered providers, by where the file has them. */
  let offered: ReadonlyMap<string, Offered> = new Map();
  const problemsOf = ({ address, discovery, secret }: Offered) =>
    [
      discovery,
      secret,
      router.value.hosts.has(address)
        ? undefined
        : "`redirectUri` is not at an address under Public address in Settings",
    ].filter((problem) => problem !== undefined);
  const report = () => {
    if (generation === undefined) return;
    const now = entries.map((entry) => {
      const provider = offered.get(entry.at);
      const problems = provider === undefined ? [] : problemsOf(provider);
      if (problems.length === 0) return entry;
      return { ...entry, text: `${entry.text}, but nobody can sign in: ${problems.join("; ")}` };
    });
    file.report({ generation, reporter: REPORTER, entries: now });
  };
  own.on(own.follow(file.attach), async ({ value: state }) => {
    const read = readProviders(state);
    const asked = read.providers.map(async (named): Promise<[string, Offered]> => {
      const oidc = new Oidc(named);
      const [secret, discovery] = await Promise.all([
        oidc.secretProblem(),
        oidc.discoveryProblem(),
      ]);
      const { host: address } = new URL(named.settings.redirectUri);
      return [pointerOf(named.name), { oidc, address, secret, discovery }];
    });
    offered = new Map(await Promise.all(asked));
    ({ generation } = state);
    ({ entries } = read);
    report();
  });
  own.on(router, report);
  // A provider on the same machine may start after Roam does, and a password store be opened later.
  own.onLive(async (ctx) => {
    for (;;) {
      await sleep(60_000, ctx);
      const failed = [...offered.values()].filter((each) => each.discovery ?? each.secret);
      for (const provider of failed) {
        provider.discovery = await provider.oidc.discoveryProblem();
        if (provider.secret !== undefined) provider.secret = await provider.oidc.secretProblem();
      }
      if (failed.length > 0) report();
    }
  });
}

/** Contributes the file's provider number `slot`, or one without routes while there is none. */
function serveSlot(host: FacetHost<PiRoamPrincipal>, slot: number, access: () => Access): void {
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

function providerOf(named: NamedProvider, access: () => Access): SignInProvider {
  const { name, settings } = named;
  const oidc = new Oidc(named);
  const json = (value: JsonValue, status = 200) => ({ kind: "json", value, status }) as const;
  const post: SignInRoute = async (request, ctx) => {
    const { state, code, error } = ((await request.json()) ?? {}) as Record<string, unknown>;
    if (typeof state !== "string") return json(await oidc.start());
    if (typeof code !== "string") return oidc.refuse(state, String(error));
    const claims = await oidc.finish(state, code);
    const label = browserLabel(request.headers.get("user-agent"));
    const done = await signIn(named, claims, label, access(), ctx);
    if (done.kind === "signed-in") return json({ token: done.token, lastsMs: done.lastsMs });
    reportError(`fireproof.oidc: refused an account of ${name}`, done.why, ctx);
    const account = nameOf(claims, ["preferred_username", "email", "name"]) ?? null;
    return json({ account, leave: await oidc.signOutUrl() }, 403);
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

type Done =
  /** `lastsMs` is `null` for a sign-in that the file doesn't end by its age. */
  | { readonly kind: "signed-in"; readonly token: string; readonly lastsMs: number | null }
  /** `why` is for the log: it names claims, never their values. */
  | { readonly kind: "refused"; readonly why: string };

/** Signs in whoever `claims` are, as the machine's owner or as themself. */
async function signIn(
  { name: provider, settings }: NamedProvider,
  claims: Claims,
  label: string,
  access: Access,
  ctx: Ctx,
): Promise<Done> {
  const { owner, people } = settings;
  const subject = claims.sub;
  const refused = (why: string): Done => ({ kind: "refused", why });
  const flow = await ctx.get(SignInFlow, {});
  const machineOwner = await (await ctx.get(People, {})).owner({}, ctx);
  const complete = async (as: { name: string; makes: "none" | "person"; groups?: string[] }) => {
    const done = await flow.complete({ provider, subject, label, kind: "browser", ...as }, ctx);
    return done.kind === "signed-in" ? done : undefined;
  };
  const known: PersonId | null = await flow.personOf({ provider, subject }, ctx);
  if (owner !== undefined && claimOf(claims, owner.claim) === owner.value) {
    // Who came in by a group before leaves that person behind, whom no edit of the file would reach any more.
    if (known !== null && known !== machineOwner.person) await access.shutOut(provider, known, ctx);
    await flow.identify({ provider, subject, person: machineOwner.person }, ctx);
    const done = await complete({ name: machineOwner.name, makes: "none" });
    if (done === undefined) return refused("the Pi's owner was removed meanwhile");
    if (!(await access.hasOwner(provider, owner))) {
      await flow.revokeIdentity({ provider, subject }, ctx);
      return refused("the file changed meanwhile");
    }
    return { kind: "signed-in", token: done.issued.token, lastsMs: null };
  }

  // As the machine's owner they would keep every power, whatever their groups.
  if (known === machineOwner.person)
    return refused("`owner` named them once, so no group can let them in");
  const values = people === undefined ? [] : [claimOf(claims, people.claim)].flat();
  const groups =
    people === undefined
      ? []
      : groupsOf(
          people,
          values.filter((value) => typeof value === "string"),
        );
  if (people === undefined || groups.length === 0) {
    if (known !== null) await access.shutOut(provider, known, ctx);
    const asked = new Set([owner?.claim, people?.claim].filter((claim) => claim !== undefined));
    return refused([...asked].map((claim) => whyNot(claims, claim)).join("; "));
  }
  const name = nameOf(claims, ["name", "preferred_username", "email"]) ?? subject.slice(0, 200);
  const done = await complete({ name, makes: "person", groups });
  if (done === undefined) return refused("an owner removed them meanwhile");
  try {
    if (!(await access.admit(provider, done.person, ctx)))
      return refused("the file changed meanwhile");
  } catch (error) {
    const { signIn } = done.issued;
    await (await ctx.get(SignIns, {})).revoke({ person: done.person, signIn }, ctx);
    throw error;
  }
  return {
    kind: "signed-in",
    token: done.issued.token,
    lastsMs: signInDaysOf(people) * DAY_MS,
  };
}

/** Why the claim `name` lets nobody in. */
function whyNot(claims: Claims, name: string): string {
  if (!Object.hasOwn(claims, name))
    return `the ID token has no \`${name}\`, only ${Object.keys(claims).sort().join(", ")}`;
  if (claimOf(claims, name) === undefined)
    return `the provider does not say that the \`${name}\` is verified`;
  return `the file names nothing in the ID token's \`${name}\``;
}

/** The first of `names` that `claims` have a text for. */
function nameOf(claims: Claims, names: readonly string[]): string | undefined {
  for (const claim of names) {
    const value = claims[claim];
    if (typeof value === "string" && value.trim() !== "") return value.trim().slice(0, 200);
  }
  return undefined;
}
