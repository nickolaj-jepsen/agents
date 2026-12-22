// What the people of a provider may do: the `people` of its entry in the file, set through the objects
// Roam's own Share and People pages use, as the machine's owner.
import {
  AllPeople,
  type Context,
  type Ctx,
  epochNow,
  PI_WORKSPACE,
  Person,
  type PersonId,
  type PiRoamPrincipal,
  type PluginName,
  reportError,
  sleep,
  Workspace,
} from "@earendil-works/pi-roam/v1";
import { People, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { LEVELS, type Level, type NamedProvider, type PeopleSettings } from "./config.ts";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const SIGN_IN_DAYS = 7;
const PAGE = 100;

/** The highest level the file gives `value` of the claim. */
const levelOf = (people: PeopleSettings | undefined, value: string): Level | undefined =>
  LEVELS.find((level) => people?.roles[level]?.includes(value));

/** Those of a claim's `values` that the file names. They become the person's groups; without one, nobody comes in. */
export const groupsOf = (people: PeopleSettings, values: readonly string[]): string[] => [
  ...new Set(values.filter((value) => levelOf(people, value) !== undefined)),
];

/** Who Roam says put a person in a group when this provider's sign-in did. */
const sourceOf = (provider: string) => ({
  kind: "plugin" as const,
  plugin: "pi.sign-in" as PluginName,
  name: provider,
});

export class Access {
  readonly #runtime: () => Pick<ServerRuntime, "host">;
  #providers: ReadonlyMap<string, PeopleSettings | undefined> = new Map();
  /** One change at a time, each by the newest file, so an older one is never applied last. */
  #turn: Promise<unknown> = Promise.resolve();

  constructor(runtime: () => Pick<ServerRuntime, "host">) {
    this.#runtime = runtime;
  }

  /** Follows the file: sets the roles of the people of each provider that is new, changed or gone. */
  async follow(providers: readonly NamedProvider[], context: Context): Promise<void> {
    const before = this.#providers;
    const now = new Map(providers.map(({ name, settings }) => [name, settings.people]));
    this.#providers = now;
    for (const name of new Set([...before.keys(), ...now.keys()])) {
      const isSame = JSON.stringify(before.get(name)) === JSON.stringify(now.get(name));
      if (before.has(name) && isSame) continue;
      try {
        await this.#inTurn(async (ctx) => {
          const persons = await peopleOf(name, ctx);
          // The file lets none of them in any more.
          if (now.get(name) === undefined)
            await (await ctx.get(SignIns, {})).revokeOf({ persons: [...persons] }, ctx);
          for (const person of persons) await this.#set(name, person, ctx);
        }, context);
      } catch (error) {
        if (context.abortSignal?.aborted === true) return;
        reportError("fireproof.oidc: setting the file's roles", error, context);
      }
    }
  }

  /** Gives `person`, who just signed in, what their groups say. */
  admit(provider: string, person: PersonId, context: Context): Promise<void> {
    return this.#inTurn((ctx) => this.#set(provider, person, ctx), context);
  }

  /** Takes from `person` what the provider gave them, and ends their sign-ins on every device. */
  shutOut(provider: string, person: PersonId, context: Context): Promise<void> {
    return this.#inTurn(async (ctx) => {
      await (await ctx.get(SignIns, {})).revokeOf({ persons: [person] }, ctx);
      const people = await ctx.get(People, {});
      await people.setSourceGroups({ source: sourceOf(provider), person, groups: [] }, ctx);
      await this.#set(provider, person, ctx);
    }, context);
  }

  /** Ends sign-ins older than the file allows, every hour, so that a change at the provider gets here. */
  async retire(context: Context): Promise<void> {
    for (;;) {
      try {
        await this.retireOnce(context);
      } catch (error) {
        if (context.abortSignal?.aborted === true) return;
        reportError("fireproof.oidc: ending old sign-ins", error, context);
      }
      await sleep(HOUR_MS, context);
    }
  }

  retireOnce(context: Context): Promise<void> {
    return this.#inTurn(async (ctx) => {
      const signIns = await ctx.get(SignIns, {});
      for (const [name, people] of this.#providers) {
        if (people === undefined) continue;
        const oldest = epochNow() - (people.signInDays ?? SIGN_IN_DAYS) * DAY_MS;
        for (const person of await peopleOf(name, ctx)) {
          // Another device's sign-in came from a link the person made, not from the provider: it counts too.
          const rows = await whole((after) =>
            signIns.rows.ofPersonByLastUse.page({ person }, PAGE, ctx, after),
          );
          for (const { signIn, createdAt } of rows)
            if (createdAt < oldest) await signIns.revoke({ person, signIn }, ctx);
        }
      }
    }, context);
  }

  /** Runs `change` as the machine's owner, whom alone Roam lets make another owner. */
  #inTurn(change: (ctx: Ctx) => Promise<void>, context: Context): Promise<void> {
    const turn = this.#turn.then(async () => {
      const { host } = this.#runtime();
      const owner = await host.root(
        async (ctx) => (await ctx.get(People, {})).owner({}, ctx),
        context,
      );
      const principal: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
      await host.root(change, context, { principal });
    });
    this.#turn = turn.catch(() => undefined);
    return turn;
  }

  /** Sets the Global role of each group the provider put `person` in, and whether they are an owner. */
  async #set(provider: string, person: PersonId, ctx: Ctx): Promise<void> {
    const people = this.#providers.get(provider);
    const them = await ctx.get(Person, { person });
    const { setRole, unsetRole } = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
    if (setRole === undefined || unsetRole === undefined)
      throw new Error("oidc: the machine's owner may not share Global");
    let owner = false;
    for (const { group, name, managedBy } of (await look(them.groups, ctx)).rows) {
      const { kind, plugin, name: source } = { plugin: "", name: "", ...managedBy };
      if (kind !== "plugin" || plugin !== "pi.sign-in" || source !== provider) continue;
      const level = levelOf(people, name);
      const party = { kind: "group", group } as const;
      if (level === "owner") owner = true;
      if (level === undefined || level === "owner" || level === "member")
        await unsetRole({ party }, ctx);
      else await setRole({ party, role: level }, ctx);
    }
    if ((await look(them.info, ctx)).owner !== owner)
      await (await ctx.get(AllPeople, {})).setOwner({ person, owner }, ctx);
  }
}

/** Everyone who has signed in through `provider` as themself, so not the machine's owner. */
async function peopleOf(provider: string, ctx: Ctx): Promise<readonly PersonId[]> {
  const { identities } = await ctx.get(SignInFlow, {});
  const { person: owner } = await (await ctx.get(People, {})).owner({}, ctx);
  const rows = await whole((after) => identities.ofProvider.page({ provider }, PAGE, ctx, after));
  return [...new Set(rows.map(({ person }) => person))].filter((person) => person !== owner);
}

/** Every row of a query that answers a page at a time, read before any of them is changed. */
async function whole<T>(
  page: (options: { after?: string }) => Promise<{ readonly items: T[]; readonly next?: string }>,
): Promise<T[]> {
  const rows: T[] = [];
  let after: string | undefined;
  do {
    const read = await page(after === undefined ? {} : { after });
    rows.push(...read.items);
    after = read.next;
  } while (after !== undefined);
  return rows;
}

/** A state's value now. */
async function look<T>(
  state: { watch(ctx: Context): Promise<{ readonly value: T; stop(): unknown }> },
  ctx: Ctx,
): Promise<T> {
  const watch = await state.watch(ctx);
  await watch.stop();
  return watch.value;
}
