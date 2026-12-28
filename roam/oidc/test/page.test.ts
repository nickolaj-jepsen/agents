// The two scripts of the signed-out browser, run against stand-ins for what they use of it.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { createContext, runInContext } from "node:vm";
import { PAGE_SIGN_IN_STORAGE, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import type { NamedProvider } from "../config.ts";
import { signedOutScript, signInPage } from "../page.ts";
import { DAY, KANIDM, PATH } from "./harness.ts";

const ORIGIN = "https://roam.test";
const named = (more = {}): NamedProvider => ({ name: "idp", settings: { ...KANIDM, ...more } });

class Storage {
  readonly #items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.#items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.#items.set(key, value);
  }
  removeItem(key: string): void {
    this.#items.delete(key);
  }
}

/** One browser tab: its storage lasts, everything else is of one page. */
let session: Storage;
let local: Storage;
beforeEach(() => {
  session = new Storage();
  local = new Storage();
});

type Element = Record<string, unknown> & { firstChild?: Element; append(...more: Element[]): void };
type Loaded = {
  /** Where the page went, `null` while it stays. */
  readonly went: string | null;
  readonly how: "replace" | "assign" | null;
  readonly posted: readonly unknown[];
  /** The page's own elements by id, and those a script added to its body. */
  readonly ids: Record<string, Element>;
  readonly added: readonly Element[];
};

const element = (): Element => {
  const children: Element[] = [];
  return { children, hidden: true, append: (...more) => void children.push(...more) };
};

/** Runs `source` on a page at `href`, reached by a navigation of type `type`. */
async function load(
  source: string,
  href: string,
  { type = "navigate", answers = [] as readonly Response[] } = {},
): Promise<Loaded> {
  const at = { went: null as string | null, how: null as Loaded["how"] };
  const go = (how: "replace" | "assign") => (to: string) => Object.assign(at, { went: to, how });
  const ids: Record<string, Element> = {};
  for (const id of ["status", "ways", "leave", "other"]) ids[id] = element();
  ids.leave!.firstChild = element();
  const body = element();
  const posted: unknown[] = [];
  const left = [...answers];
  const { origin, search } = new URL(href);
  const page = createContext({
    Date,
    JSON,
    URLSearchParams,
    CSSStyleSheet: class {
      replaceSync(): void {}
    },
    sessionStorage: session,
    localStorage: local,
    performance: { getEntriesByType: () => [{ type }] },
    location: { href, origin, search, replace: go("replace"), assign: go("assign") },
    history: { replaceState: () => undefined },
    document: {
      body,
      adoptedStyleSheets: [],
      createElement: element,
      getElementById: (id: string) => ids[id],
    },
    addEventListener: (_: string, run: () => void) => run(),
    fetch: async (_: string, init: { body: string }) => {
      posted.push(JSON.parse(init.body));
      return left.shift() ?? Response.error();
    },
  });
  await runInContext(source, page);
  // What a script starts and doesn't wait for.
  await new Promise((resolve) => setTimeout(resolve, 5));
  return { ...at, posted, ids, added: body.children as Element[] };
}

const signedOut = (providers: readonly NamedProvider[], type = "navigate", path = "/") =>
  load(signedOutScript(providers), `${ORIGIN}${path}`, { type });
const signIn = (search: string, ...answers: readonly Response[]) =>
  signInWith(named(), search, ...answers);
const signInWith = (provider: NamedProvider, search: string, ...answers: readonly Response[]) => {
  const script = /<script nonce="n">([\s\S]*)<\/script>/.exec(signInPage(provider, "n"))![1]!;
  return load(script, `${ORIGIN}${PATH}${search}`, { answers });
};

describe("the signed-out page", () => {
  const auto = [named({ autoRedirect: true })];

  it("offers a button for each provider, which opens it and keeps the way back", async () => {
    const { went, added } = await signedOut([named()], "navigate", "/w/1?x=2#y");
    assert.equal(went, null);
    const [button, ...more] = added[0]!.children as Element[];
    assert.deepEqual(more, []);
    assert.equal(button!.textContent, `Sign in with ${KANIDM.title}`);
    (button!.onclick as () => void)();
    assert.equal(session.getItem("fireproof.oidc.open"), `${ORIGIN}/w/1?x=2#y`);
  });

  it("offers nothing at another address than the provider sends back to", async () => {
    const { went, added } = await load(signedOutScript(auto), "http://127.0.0.1:8798/");
    assert.equal(went, null);
    assert.deepEqual(added, []);
  });

  it("goes to the provider by itself, but not on Back or after a sign-out", async () => {
    assert.equal((await signedOut(auto)).went, PATH);
    for (const type of ["back_forward", "reload"]) {
      const { went, added } = await signedOut(auto, type);
      assert.equal(went, null, type);
      assert.equal((added[0]!.children as Element[]).length, 1, type);
    }
  });

  it("goes there by itself when a sign-in ended by its age", async (t) => {
    session.setItem("fireproof.oidc.state", "s");
    const lastsMs = 2 * DAY;
    await signIn("?state=s&code=c", Response.json({ token: "id-1.secret", lastsMs }));
    assert.equal(local.getItem(SIGN_IN_STORAGE), "id-1.secret");
    session.setItem(PAGE_SIGN_IN_STORAGE, "id-1.secret");
    assert.equal((await signedOut(auto, "reload")).went, null);

    const now = Date.now();
    t.mock.method(Date, "now", () => now + lastsMs);
    assert.equal((await signedOut(auto, "reload")).went, PATH);
    session.setItem(PAGE_SIGN_IN_STORAGE, "id-2.secret");
    assert.equal((await signedOut(auto, "reload")).went, null);
  });
});

describe("the sign-in page", () => {
  const status = ({ ids }: Loaded) => ids.status!.textContent;

  it("starts a login, and ends it in the tab that started it", async () => {
    const to = "https://idp.test/authorize";
    const started = await signIn("", Response.json({ to, state: "s" }));
    assert.equal(started.went, to);
    session.setItem("fireproof.oidc.open", `${ORIGIN}/w/1`);
    const answer = Response.json({ token: "id-1.secret", lastsMs: null });
    const { went, posted } = await signIn("?state=s&code=c", answer);
    assert.deepEqual(posted, [{ state: "s", code: "c" }]);
    assert.equal(went, `${ORIGIN}/w/1`);
    assert.equal(local.getItem(SIGN_IN_STORAGE), "id-1.secret");
  });

  it("says nothing of the address's own when it started no login", async () => {
    for (const search of ["?state=s&code=c", "?state=s&error=access_denied", "?error=x"]) {
      const page = await signIn(search);
      assert.equal(status(page), "This sign-in was not started here.");
      assert.deepEqual(page.posted, []);
      assert.equal(page.went, null);
    }
  });

  it("names a refused account, and where to sign it out", async () => {
    session.setItem("fireproof.oidc.state", "s");
    const leave = "https://idp.test/logout";
    const answer = Response.json({ account: "bob", leave }, { status: 403 });
    const page = await signIn("?state=s&code=c", answer);
    assert.match(String(status(page)), /signed you in as bob, an account that may not use this Pi/);
    assert.equal(page.ids.leave!.firstChild!.href, leave);
    assert.equal(page.ids.leave!.hidden, false);
    assert.equal(page.ids.ways!.hidden, false);
    assert.equal(local.getItem(SIGN_IN_STORAGE), null);
  });

  it("sends a refused account to the provider's choice of accounts where it has one", async () => {
    const refused = async (more: object) => {
      session.setItem("fireproof.oidc.state", "s");
      const answer = Response.json({ account: "bob", leave: "https://idp.test/" }, { status: 403 });
      return String(status(await signInWith(named(more), "?state=s&code=c", answer)));
    };
    assert.match(await refused({}), /sign out at Test <\/script> IdP first\.$/);
    assert.match(
      await refused({ chooseAccount: true }),
      /To use another one, try again and choose it\.$/,
    );
  });

  it("offers the other ways in after a failure, without going straight back", async () => {
    const page = await signIn("");
    assert.match(String(status(page)), /can't be reached/);
    (page.ids.other!.onclick as () => void)();
    const auto = [named({ autoRedirect: true })];
    assert.equal((await signedOut(auto)).went, null);
    assert.equal((await signedOut(auto)).went, PATH);
  });

  it("shows the provider's error code, never another text, and tells the server", async () => {
    for (const [error, shown] of [
      ["login_required", "could not sign you in (login_required)."],
      ["Call 555-0100 now", "could not sign you in."],
    ] as const) {
      session.setItem("fireproof.oidc.state", "s");
      const page = await signIn(`?${new URLSearchParams({ state: "s", error })}`);
      assert.ok(String(status(page)).endsWith(shown), String(status(page)));
      assert.deepEqual(page.posted, [{ state: "s", error }]);
    }
  });
});
