// What a restart, and time going by, do to who is signed in.
import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
  configure,
  DAY,
  enter,
  eventually,
  fileOf,
  find,
  follow,
  linkOf,
  people,
  restart,
  ROLES,
  serve,
  works,
} from "./harness.ts";

serve();

describe("a restart", () => {
  const DROPPED = fileOf({});

  it("applies what changed in the file while Roam was stopped", async () => {
    await configure(people(ROLES));
    const ann = await enter("ann");
    const mo = await enter("mo", ["owners"]);
    await restart();
    assert.ok(await works(ann.token));
    assert.ok(await works(mo.token));
    await restart(DROPPED);
    assert.equal(await works(ann.token), false);
    assert.equal(await works(mo.token), false);
    assert.equal((await find("mo"))?.owner, false);
  });

  it("ends nobody's access over a file it can't read, and still counts their days", async (t) => {
    await configure(people(ROLES, { signInDays: 2 }));
    const mo = await enter("mo", ["owners"]);
    await restart("{ nonsense");
    assert.ok(await works(mo.token));
    assert.equal((await find("mo"))?.owner, true);
    later(t, 2.1);
    await restart();
    // Nobody can sign in, so there is no `looked`.
    await eventually(() => works(mo.token), false);
    await restart(DROPPED);
    assert.equal((await find("mo"))?.owner, false);
  });

  it("ends sign-ins that are older than the file allows, but not the machine owner's", async (t) => {
    await configure(people(ROLES, { signInDays: 2 }));
    const old = await enter("old", ["viewers"]);
    const ann = await enter("ann");
    const pass = later(t, 1.9);
    const fresh = await enter("new", ["viewers"]);
    await restart();
    await looked();
    assert.ok(await works(old.token));
    pass(2.1);
    await restart();
    await looked();
    assert.equal(await works(old.token), false);
    assert.ok(await works(fresh.token));
    assert.ok(await works(ann.token));
  });

  it("lets no device link stretch the days, only a sign-in at the provider", async (t) => {
    await configure(people(ROLES, { signInDays: 2 }));
    const bob = await enter("bob", ["viewers"]);
    const { person } = (await find("bob"))!;
    const pass = later(t, 1.5);
    const first = await follow(await linkOf({ person, name: "bob" }));
    assert.ok(await works(first.token));
    // A link itself lasts ten minutes.
    pass(1.999);
    const unused = await linkOf({ person, name: "bob" });
    pass(2.001);
    await restart();
    await looked();
    assert.equal(await works(first.token), false);
    assert.equal(await works(bob.token), false);
    assert.notEqual((await follow(unused)).status, 200);

    const again = await enter("bob", ["viewers"]);
    pass(3.9);
    const second = await follow(await linkOf({ person, name: "bob" }));
    await restart();
    await looked();
    assert.ok(await works(again.token));
    assert.ok(await works(second.token));
  });

  /** Moves the clock `days` on from now, and answers what moves it again, from the same start. */
  function later(t: TestContext, days: number): (days: number) => void {
    const start = Date.now();
    let past = days;
    t.mock.method(Date, "now", () => start + past * DAY);
    return (next) => {
      past = next;
    };
  }
  /** Waits for the look at the sign-ins that a start takes: a sign-in gets its turn after it. */
  const looked = async () => assert.equal((await enter("someone", ["viewers"])).status, 200);
});
