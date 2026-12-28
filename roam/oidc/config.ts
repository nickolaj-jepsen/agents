// The plugin's file, `fireproof.oidc.json`: what it may say, and which of its providers can run.
import { arr, bool, int, map, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import {
  type ConfigEntryReport,
  type ConfigState,
  defineConfigFile,
  type LayerRead,
} from "@earendil-works/pi-roam/v1/server";
import { SIGN_IN_PREFIX } from "@earendil-works/pi-roam/v1/server/sign-in";
import { oidcPlugin } from "./plugin.ts";

/** What a value of the people's claim can give, the highest first. A member has no role until given one in Share. */
export const LEVELS = ["owner", "admin", "editor", "participant", "viewer", "member"] as const;
export type Level = (typeof LEVELS)[number];

const Values = opt(arr(str({ min: 1, max: 200 })));
const PeopleEntry = obj({
  claim: str({ min: 1 }),
  roles: obj({
    owner: Values,
    admin: Values,
    editor: Values,
    participant: Values,
    viewer: Values,
    member: Values,
  }),
  signInDays: opt(int({ min: 1, max: 400 })),
});
const Provider = obj({
  title: str({ min: 1, max: 60 }),
  issuer: str({ min: 1 }),
  clientId: str({ min: 1 }),
  clientSecret: opt(str({ min: 1 })),
  redirectUri: str({ min: 1 }),
  scopes: opt(arr(str({ min: 1 }))),
  owner: opt(obj({ claim: str({ min: 1 }), value: str({ min: 1 }) })),
  people: opt(PeopleEntry),
  autoRedirect: opt(bool()),
  chooseAccount: opt(bool()),
});
const File = obj({ $schema: opt(str()), providers: opt(map(Provider)) });

export type ProviderSettings = Static<typeof Provider>;
export type PeopleSettings = Static<typeof PeopleEntry>;
export type NamedProvider = { readonly name: string; readonly settings: ProviderSettings };
type FileValue = Static<typeof File>;

/** How many providers can run at once: a plugin contributes each from an object declared at its start. */
export const MAX_PROVIDERS = 4;

/** What reports each version of the file: the entries themselves, and that everyone has the access they give. */
export const REPORTER = oidcPlugin.id("config");
export const ACCESS = oidcPlugin.id("access");

export const OidcFile = defineConfigFile({
  name: "fireproof.oidc.json",
  format: "jsonc",
  schema: File,
  display: { "/providers/*": "present" },
  reporters: [REPORTER, ACCESS],
});

export const pathOf = (name: string): string => `${SIGN_IN_PREFIX}${name}/`;

/** A layer's value: the last good one while its file can't be read, so a typo signs nobody out. */
function valueOf(layer: LayerRead<FileValue>): FileValue {
  if (layer.kind === "read") return layer.value;
  return layer.kind === "unreadable" ? (layer.held?.value ?? {}) : {};
}

function isHttps(url: string): boolean {
  return URL.parse(url)?.protocol === "https:";
}

/** Why provider `name` can't run, or `undefined`. Shown to people, so it never quotes a value. */
function problemOf(name: string, settings: ProviderSettings): string | undefined {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))
    return "the name may hold lowercase letters, digits and single dashes only";
  if (RESERVED.has(name)) return "the name is taken by Roam";
  // The ID token's signature is not checked (see oidc.ts), which holds over TLS alone.
  if (!isHttps(settings.issuer)) return "`issuer` must be an https URL";
  const redirect = URL.parse(settings.redirectUri);
  if (redirect?.protocol !== "https:" || redirect.href !== `${redirect.origin}${pathOf(name)}`)
    return `\`redirectUri\` must be this Pi's https address followed by ${pathOf(name)}`;
  if (settings.clientSecret !== undefined && !/^(!.|\$[A-Za-z_]\w*$)/.test(settings.clientSecret))
    return '`clientSecret` must be "$NAME" or "!command", never the secret itself';
  const isNamed = LEVELS.some((level) => settings.people?.roles[level]?.length);
  if (settings.owner === undefined && !isNamed)
    return "nobody could sign in: it needs `owner`, or `people` with a value for some role";
  return undefined;
}

/** The names of Roam's own sign-in routes, its sign-in and Radius plugins'. */
const RESERVED = new Set(["owner", "invite", "link", "radius"]);

/** What the file says of whom provider `name` lets in. */
export type Lets = Pick<ProviderSettings, "owner" | "people">;

/** Whom the file lets in, by provider. */
export type Followed = {
  /** Every entry there, one that can't run too: a mistake in its address is no reason to sign its people out. */
  readonly lets: ReadonlyMap<string, Lets>;
  /** Whether all of the file was read, so that a provider it lacks is gone from it. */
  readonly isWhole: boolean;
};

/** The providers that run, by name, and what to report of the rest. A device policy's entry wins. */
export function readProviders(state: ConfigState<FileValue, FileValue>): {
  readonly providers: readonly NamedProvider[];
  readonly entries: readonly ConfigEntryReport[];
  readonly followed: Followed;
} {
  const providers: NamedProvider[] = [];
  const entries: ConfigEntryReport[] = [];
  const lets = new Map<string, Lets>();
  const { layers } = state;
  const admin = valueOf(layers.admin).providers ?? {};
  // A policy that was never read may hold an entry of the same name, which would win.
  const isPolicyKnown = layers.admin.kind !== "unreadable" || layers.admin.held !== undefined;
  const pi = (isPolicyKnown && valueOf(layers.pi).providers) || {};
  for (const name of [...new Set([...Object.keys(admin), ...Object.keys(pi)])].sort()) {
    const layer = Object.hasOwn(admin, name) ? "admin" : "pi";
    const settings = (layer === "admin" ? admin : pi)[name]!;
    const problem =
      problemOf(name, settings) ??
      (providers.length === MAX_PROVIDERS
        ? `only ${MAX_PROVIDERS} providers can run at once`
        : undefined);
    if (problem === undefined) providers.push({ name, settings });
    // The people of a reserved name are another plugin's.
    if (!RESERVED.has(name)) lets.set(name, { owner: settings.owner, people: settings.people });
    entries.push({
      at: pointerOf(name),
      layer,
      status: problem === undefined ? "applied" : "not-applied",
      text: problem ?? "offered on the signed-out page",
    });
  }
  const isWhole =
    state.problems.length === 0 && Object.values(layers).every(({ kind }) => kind !== "unreadable");
  return { providers, entries, followed: { lets, isWhole } };
}

/** Where the file has provider `name`. */
export const pointerOf = (name: string): string =>
  `/providers/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`;
