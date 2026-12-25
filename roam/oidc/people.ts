// Who may do what, and for how long: the `owner` and `people` of each entry in the file, set through the objects
// Roam's own Share and People pages use, as the machine's owner.
import {
  AllPeople,
  type Context,
  type Ctx,
  EpochMs,
  epochNow,
  eq,
  inArray,
  PI_WORKSPACE,
  Person,
  type PersonId,
  type PiRoamPrincipal,
  type PluginName,
  query,
  reportError,
  type StoreSelf,
  sleep,
  str,
  Workspace,
} from "@earendil-works/pi-roam/v1";
import { People, PersonsRemoved, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { type Followed, LEVELS, type Lets, type Level, type PeopleSettings } from "./config.ts";
import { oidcPlugin } from "./plugin.ts";

export const DAY_MS = 24 * 60 * 60_000;
const PAGE = 100;

/** How long a sign-in of the file's `people` lasts. */
export const signInDaysOf = (people: PeopleSettings): number => people.signInDays ?? 7;

/**
 * Whom the file let in when it was last applied, by provider. Kept, so that an edit made while Roam is stopped counts
 * too, and a file that can't be read at the start ends nobody's access and lengthens nobody's. `lets` is JSON text and
 * not a `json` column, whose version every new setting would have to raise.
 */
const Applied = oidcPlugin.table("applied", {
  version: 1,
  columns: { provider: str(), lets: str() },
  key: ["provider"],
});

/** When a provider last let a person in. A device link signs them in with no word from it. */
const Vouched = oidcPlugin.table("vouched", {
  version: 1,
  columns: { provider: str(), person: str<PersonId>(), at: EpochMs },
  key: ["provider", "person"],
});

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
  readonly #own: StoreSelf<PiRoamPrincipal>;
  readonly #runtime;
  readonly #applied;
  readonly #vouched;
  #lets: Followed["lets"] = new Map();
  /** The providers whose people are as `#lets` says, since the start. */
  readonly #settled = new Set<string>();
  /** Done once the file was first followed: until then `#lets` lets nobody in. */
  readonly #followed = Promise.withResolvers<void>();
  /** One change at a time, each by the newest file, so an older one is never applied last. */
  #turn: Promise<unknown> = Promise.resolve();

  constructor(own: StoreSelf<PiRoamPrincipal>) {
    this.#own = own;
    this.#runtime = own.registry(ServerRuntime);
    this.#applied = own.table(Applied);
    this.#vouched = own.table(Vouched);
    own.contribute(PersonsRemoved, async (persons, context) => {
      await own.tx((tx) => {
        tx.deleteWhere(this.#vouched, (row) => inArray(row.person, [...persons]));
      }, context);
    });
    own.onLive((ctx) => this.#retire(ctx));
  }

  /** Follows the file: sets what the people of each provider that is new, changed or gone may do. */
  follow({ lets, isWhole }: Followed, context: Context): Promise<void> {
    return this.#inTurn(async (ctx) => {
      const before = new Map<string, Lets>();
      for await (const row of this.#applied.rows(query(Applied), ctx))
        before.set(row.provider, JSON.parse(row.lets) as Lets);
      this.#lets = isWhole ? lets : new Map([...before, ...lets]);
      let isDone = true;
      for (const provider of new Set([...before.keys(), ...this.#lets.keys()]))
        if (!(await this.#settle(provider, before.get(provider), ctx))) isDone = false;
      this.#followed.resolve();
      // Roam calls again, later each time.
      if (!isDone) throw new Error("oidc: not everyone has the access that the file gives");
    }, context);
  }

  /** Gives `person`, who just signed in, what their groups say. Whether the file still lets them in. */
  async admit(provider: string, person: PersonId, context: Context): Promise<boolean> {
    await this.#followed.promise;
    let isLetIn = false;
    await this.#inTurn(async (ctx) => {
      isLetIn = await this.#set(provider, person, ctx);
      if (!isLetIn) return this.#end(person, ctx);
      await this.#own.tx((tx) => {
        tx.put(this.#vouched, { provider, person, at: epochNow() });
      }, ctx);
    }, context);
    return isLetIn;
  }

  /** Whether the file still has the `owner` as whom someone just signed in. A later change ends their sign-in itself. */
  async hasOwner(provider: string, owner: Lets["owner"]): Promise<boolean> {
    await this.#followed.promise;
    await this.#turn;
    return isSameOwner({ owner }, this.#lets.get(provider));
  }

  /** Takes from `person` what the provider gave them, and ends their sign-ins on every device. */
  async shutOut(provider: string, person: PersonId, context: Context): Promise<void> {
    await this.#followed.promise;
    await this.#inTurn(async (ctx) => {
      await this.#end(person, ctx);
      const people = await ctx.get(People, {});
      await people.setSourceGroups({ source: sourceOf(provider), person, groups: [] }, ctx);
      await this.#set(provider, person, ctx);
    }, context);
  }

  /**
   * Ends the sign-ins that are older than the file allows, so that a change at the provider gets here. Every minute:
   * a page takes a sign-out after that age for the end by age, and redirects.
   */
  async #retire(context: Context): Promise<void> {
    await this.#followed.promise;
    for (;;) {
      await this.#inTurn(async (ctx) => {
        for (const [provider, { people }] of this.#lets) {
          if (people === undefined) continue;
          const oldest = epochNow() - signInDaysOf(people) * DAY_MS;
          await this.#each(await peopleOf(provider, ctx), ctx, (person) =>
            this.#endBefore(oldest, provider, person, ctx),
          );
        }
      }, context);
      await sleep(60_000, context);
    }
  }

  /** Ends each sign-in of `person` made before `oldest`, and all of them when `provider` last let them in before it. */
  async #endBefore(oldest: number, provider: string, person: PersonId, ctx: Ctx): Promise<void> {
    const signIns = await ctx.get(SignIns, {});
    const rows = await whole((after) =>
      signIns.rows.ofPersonByLastUse.page({ person }, PAGE, ctx, after),
    );
    if (rows.length === 0) return;
    const vouched = await this.#vouched.get({ provider, person }, ctx);
    const made = rows.filter((row) => row.provider === provider).map((row) => row.createdAt);
    if (Math.max(vouched?.at ?? 0, ...made) < oldest) return this.#end(person, ctx);
    for (const { signIn, createdAt } of rows)
      if (createdAt < oldest) await signIns.revoke({ person, signIn }, ctx);
  }

  /** Runs `change` as the machine's owner, whom alone Roam lets make another owner. */
  #inTurn(change: (ctx: Ctx) => Promise<void>, context: Context): Promise<void> {
    const turn = this.#turn.then(async () => {
      const { host } = this.#runtime.value;
      const { person, name } = await host.root(machineOwner, context);
      await host.root(change, context, { principal: { kind: "person", person, name } });
    });
    this.#turn = turn.catch(() => undefined);
    return turn;
  }

  /** Does `change` for each of `persons`, whoever it fails for. Whether it failed for nobody. */
  async #each(
    persons: readonly PersonId[],
    ctx: Ctx,
    change: (person: PersonId) => Promise<void>,
  ): Promise<boolean> {
    let isDone = true;
    for (const person of persons)
      try {
        await change(person);
      } catch (error) {
        if (ctx.abortSignal?.aborted === true) throw error;
        reportError("fireproof.oidc: setting someone's access", error, ctx);
        isDone = false;
      }
    return isDone;
  }

  /** Applies to `provider` what the file says now, when it said `before`. Whether that worked for everyone. */
  async #settle(provider: string, before: Lets | undefined, ctx: Ctx): Promise<boolean> {
    const lets = this.#lets.get(provider);
    if (this.#settled.has(provider) && JSON.stringify(before) === JSON.stringify(lets)) return true;
    this.#settled.delete(provider);
    if (before !== undefined && !isSameOwner(before, lets)) await this.#endOwner(provider, ctx);
    const isDone = await this.#each(await peopleOf(provider, ctx), ctx, async (person) => {
      if (!(await this.#set(provider, person, ctx))) await this.#end(person, ctx);
    });
    if (!isDone) return false;
    await this.#own.tx((tx) => {
      if (lets !== undefined) {
        tx.put(this.#applied, { provider, lets: JSON.stringify(lets) });
        return;
      }
      tx.delete(this.#applied, { provider });
      tx.deleteWhere(this.#vouched, (row) => eq(row.provider, provider));
    }, ctx);
    this.#settled.add(provider);
    return true;
  }

  /**
   * Sets the Global role of each group the provider put `person` in, and whether they are an owner. Whether the file
   * names one of those groups.
   */
  async #set(provider: string, person: PersonId, ctx: Ctx): Promise<boolean> {
    const people = this.#lets.get(provider)?.people;
    const them = await ctx.get(Person, { person });
    const { setRole, unsetRole } = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
    if (setRole === undefined || unsetRole === undefined)
      throw new Error("oidc: the machine's owner may not share Global");
    const levels: (Level | undefined)[] = [];
    for (const { group, name, managedBy } of (await look(them.groups, ctx)).rows) {
      const { kind, plugin, name: source } = { plugin: "", name: "", ...managedBy };
      if (kind !== "plugin" || plugin !== "pi.sign-in" || source !== provider) continue;
      const level = levelOf(people, name);
      const party = { kind: "group", group } as const;
      levels.push(level);
      if (level === undefined || level === "owner" || level === "member")
        await unsetRole({ party }, ctx);
      else await setRole({ party, role: level }, ctx);
    }
    const owner = levels.includes("owner");
    if ((await look(them.info, ctx)).owner !== owner)
      await (await ctx.get(AllPeople, {})).setOwner({ person, owner }, ctx);
    return levels.some((level) => level !== undefined);
  }

  /** Ends every sign-in of `person`, and the device link they may have made and not used yet. */
  async #end(person: PersonId, ctx: Ctx): Promise<void> {
    const signIns = await ctx.get(SignIns, {});
    await signIns.revokeOf({ persons: [person] }, ctx);
    const named = await (await ctx.get(People, {})).named({ person }, ctx);
    if (named === null) return;
    await this.#dropLink(named, ctx);
    // Someone may have used the link in between.
    await signIns.revokeOf({ persons: [person] }, ctx);
  }

  /** Ends what `provider` signed in as the machine's owner, and the devices that got in from there by a link. */
  async #endOwner(provider: string, ctx: Ctx): Promise<void> {
    const flow = await ctx.get(SignInFlow, {});
    const owner = await machineOwner(ctx);
    const subjects = (await identitiesOf(provider, ctx))
      .filter(({ person }) => person === owner.person)
      .map(({ subject }) => subject);
    if (subjects.length === 0) return;
    for (const subject of subjects) await flow.revokeIdentity({ provider, subject }, ctx);
    await this.#dropLink(owner, ctx);
    await flow.revokeIdentity({ provider: "link", subject: owner.person }, ctx);
  }

  /** Makes a device link nobody gets to see: a person has one at a time, so theirs stops working. */
  async #dropLink(
    { person, name }: { readonly person: PersonId; readonly name: string },
    ctx: Ctx,
  ): Promise<void> {
    await this.#runtime.value.host.root(
      async (as) => {
        await (await as.get(MySignIns, {})).linkDevice({ origin: "http://localhost" }, as);
      },
      ctx,
      { principal: { kind: "person", person, name } },
    );
  }
}

const isSameOwner = (a: Lets, b: Lets | undefined): boolean =>
  a.owner?.claim === b?.owner?.claim && a.owner?.value === b?.owner?.value;

const machineOwner = async (ctx: Ctx) => (await ctx.get(People, {})).owner({}, ctx);

const identitiesOf = async (provider: string, ctx: Ctx) => {
  const { identities } = await ctx.get(SignInFlow, {});
  return whole((after) => identities.ofProvider.page({ provider }, PAGE, ctx, after));
};

/** Everyone still here who has signed in through `provider` as themself, so not the machine's owner. */
async function peopleOf(provider: string, ctx: Ctx): Promise<readonly PersonId[]> {
  const people = await ctx.get(People, {});
  const owner = await machineOwner(ctx);
  const here: PersonId[] = [];
  for (const person of new Set((await identitiesOf(provider, ctx)).map((row) => row.person)))
    // An identity outlives its person when an owner removes them.
    if (person !== owner.person && (await people.named({ person }, ctx)) !== null)
      here.push(person);
  return here;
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
