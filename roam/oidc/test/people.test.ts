// Who may do what, and for how long.
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { AllPeople } from "@earendil-works/pi-roam/v1";
import {
  asOwner,
  begin,
  configure,
  enter,
  everyone,
  find,
  follow,
  idp,
  KANIDM,
  linkOf,
  logged,
  machineOwner,
  people,
  ROLES,
  serve,
  shared,
  works,
} from "./harness.ts";

serve();

describe("people", () => {
  before(() => configure(people(ROLES)));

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
    await configure({ idp: rest });
    assert.equal((await enter("ann", ["viewers"])).status, 403);
    assert.equal((await enter("ann", ["owners"])).status, 403);
    assert.match(logged.join(), /`owner` named them once/);
    await configure(people(ROLES));
    assert.equal((await enter("ann", undefined)).status, 200);
  });

  it("sets the roles again when the file changes, also for those signed in", async () => {
    const { token } = await enter("max", ["owners"]);
    const roles = { editor: ["viewers"], viewer: ["owners"] };
    await configure(people(roles));
    assert.equal((await find("max"))?.owner, false);
    assert.deepEqual(await shared(), { viewers: "editor", owners: "viewer" });
    assert.ok(await works(token));

    await configure({ idp: KANIDM });
    assert.deepEqual(await shared(), {});
    assert.equal(await works(token), false);
    await configure(people(ROLES));
    assert.equal((await find("max"))?.owner, true);
    await configure({});
    assert.equal((await find("max"))?.owner, false);
  });

  it("asks for the scopes the file adds", async () => {
    await configure({ idp: { ...people(ROLES).idp, scopes: ["groups", "openid"] } });
    assert.equal((await begin()).to.searchParams.get("scope"), "openid profile groups");
  });

  it("ends the sign-ins of whoever is left with a group the file dropped", async () => {
    await configure(people(ROLES));
    const gone = await enter("ivy", ["viewers"]);
    const kept = await enter("jo", ["viewers", "editors"]);
    const { viewer: _, ...rest } = ROLES;
    await configure(people(rest));
    assert.equal(await works(gone.token), false);
    assert.ok(await works(kept.token));
    assert.equal((await shared()).viewers, undefined);
  });

  it("goes on for the others when an owner removed one of them", async () => {
    await configure(people(ROLES));
    await enter("rob", ["viewers"]);
    const { token } = await enter("sue", ["owners"]);
    const { person } = (await find("rob"))!;
    await asOwner(async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person }, ctx));
    assert.equal(await find("rob"), undefined);

    await configure(people({ viewer: ["owners"] }));
    assert.equal((await find("sue"))?.owner, false);
    assert.ok(await works(token));
    await configure(people(ROLES));
    assert.equal((await enter("rob", ["viewers"])).status, 200);
  });

  it("keeps everyone signed in through a mistake elsewhere in their provider's entry", async () => {
    await configure(people(ROLES));
    const { token } = await enter("pat", ["owners"]);
    const ann = await enter("ann");
    const { idp: entry } = people(ROLES);
    await configure({ idp: { ...entry, redirectUri: entry.redirectUri.slice(0, -1) } });
    assert.ok(await works(token));
    assert.ok(await works(ann.token));
    assert.equal((await find("pat"))?.owner, true);

    await configure({ idp: { ...entry, redirectUri: "https://roam.test/", people: undefined } });
    assert.equal(await works(token), false);
    assert.equal((await find("pat"))?.owner, false);
  });

  it("signs out who was `owner` once the file names another, their devices too", async () => {
    await configure(people(ROLES));
    const ann = await enter("ann");
    const device = await follow(await linkOf(await machineOwner()));
    const unused = await linkOf(await machineOwner());
    assert.ok(await works(device.token));
    const kim = await enter("kim", ["viewers"]);

    const { idp: entry } = people(ROLES);
    await configure({ idp: { ...entry, title: "Another" } });
    assert.ok(await works(ann.token));
    await configure({ idp: { ...entry, owner: { claim: "preferred_username", value: "zoe" } } });
    assert.equal(await works(ann.token), false);
    assert.equal(await works(device.token), false);
    assert.notEqual((await follow(unused)).status, 200);
    assert.ok(await works(kim.token));

    const zoe = await enter("zoe");
    assert.ok(await works(zoe.token));
    await configure({});
    assert.equal(await works(zoe.token), false);
  });

  it("lets nobody in whom the file stops naming while they sign in", async () => {
    const { idp: entry } = people(ROLES);
    await configure({ idp: entry });
    const owner = { claim: "preferred_username", value: "zoe" };
    idp.meanwhile = () => configure({ idp: { ...entry, owner } });
    assert.equal((await enter("ann")).status, 403);
    const { viewer: _, ...rest } = ROLES;
    idp.meanwhile = () => configure(people(rest));
    assert.equal((await enter("ned", ["viewers"])).status, 403);
    assert.match(logged.join(), /the file changed meanwhile.*the file changed meanwhile/s);
  });

  it("ends what a person had by a group once `owner` names them", async () => {
    await configure(people(ROLES));
    const { token } = await enter("una", ["viewers"]);
    const { idp: entry } = people(ROLES);
    await configure({ idp: { ...entry, owner: { claim: "preferred_username", value: "una" } } });
    assert.equal((await enter("una", ["viewers"])).status, 200);
    assert.equal(await works(token), false);
  });
});
