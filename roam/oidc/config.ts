// The plugin's file, `fireproof.oidc.json`: what it may say, and which of its providers can run.
import { bool, map, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import {
  type ConfigEntryReport,
  type ConfigState,
  defineConfigFile,
  type LayerRead,
} from "@earendil-works/pi-roam/v1/server";
import { SIGN_IN_PREFIX } from "@earendil-works/pi-roam/v1/server/sign-in";
import { oidcPlugin } from "./plugin.ts";

const Provider = obj({
  title: str({ min: 1, max: 60 }),
  issuer: str({ min: 1 }),
  clientId: str({ min: 1 }),
  clientSecret: opt(str({ min: 1 })),
  redirectUri: str({ min: 1 }),
  owner: obj({ claim: str({ min: 1 }), value: str({ min: 1 }) }),
  autoRedirect: opt(bool()),
});
const File = obj({ $schema: opt(str()), providers: opt(map(Provider)) });

export type ProviderSettings = Static<typeof Provider>;
export type NamedProvider = { readonly name: string; readonly settings: ProviderSettings };
type FileValue = Static<typeof File>;

/** How many providers can run at once: a plugin contributes each from an object declared at its start. */
export const MAX_PROVIDERS = 4;

export const REPORTER = oidcPlugin.id("config");

export const OidcFile = defineConfigFile({
  name: "fireproof.oidc.json",
  format: "jsonc",
  schema: File,
  display: { "/providers/*": "present" },
  reporters: [REPORTER],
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
  return undefined;
}

/** The names of Roam's own sign-in routes, its sign-in and Radius plugins'. */
const RESERVED = new Set(["owner", "invite", "link", "radius"]);

/** The providers that run, by name, and what to report of the rest. A device policy's entry wins. */
export function readProviders(state: ConfigState<FileValue, FileValue>): {
  readonly providers: readonly NamedProvider[];
  readonly entries: readonly ConfigEntryReport[];
} {
  const providers: NamedProvider[] = [];
  const entries: ConfigEntryReport[] = [];
  const admin = valueOf(state.layers.admin).providers ?? {};
  const pi = valueOf(state.layers.pi).providers ?? {};
  for (const name of [...new Set([...Object.keys(admin), ...Object.keys(pi)])].sort()) {
    const layer = Object.hasOwn(admin, name) ? "admin" : "pi";
    const settings = (layer === "admin" ? admin : pi)[name]!;
    const problem =
      problemOf(name, settings) ??
      (providers.length === MAX_PROVIDERS
        ? `only ${MAX_PROVIDERS} providers can run at once`
        : undefined);
    if (problem === undefined) providers.push({ name, settings });
    entries.push({
      at: `/providers/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`,
      layer,
      status: problem === undefined ? "applied" : "not-applied",
      text: problem ?? "offered on the signed-out page",
    });
  }
  return { providers, entries };
}
