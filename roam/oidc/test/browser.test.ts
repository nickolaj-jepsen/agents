// The same scripts in a real browser, against a real Roam. Skipped without PI_ROAM_BROWSER_TESTS and a Chromium.
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Browser, BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { signedOutScript, signInPage } from "../page.ts";
import {
  asServer,
  begin,
  configure,
  find,
  get,
  idp,
  KANIDM,
  PATH,
  pathOf,
  people,
  ROLES,
  serve,
  statusOf,
  url,
} from "./harness.ts";

describe("in a browser", { skip: BROWSER_SKIP }, () => {
  serve();
  let page: Browser;

  before(() => configure({ idp: { ...people(ROLES).idp, title: "Kanidm" } }));
  beforeEach(async () => {
    page = await Browser.start();
    page.allowWarnings("the page is Roam's own");
  });
  afterEach(() => page.close());

  /**
   * The plugin offers https addresses only, which this server has none of: the page gets the script from here,
   * when Roam would give it.
   */
  const offer = (names: Record<string, object>) => {
    const offered = Object.entries(names).map(([name, more]) => ({
      name,
      settings: { ...KANIDM, redirectUri: url(pathOf(name)), ...more },
    }));
    const isSignedOut = `!localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`;
    return page.call("Page.addScriptToEvaluateOnNewDocument", {
      source: `if (!location.pathname.startsWith("/_pi-roam/") && ${isSignedOut}) ${signedOutScript(offered)}`,
    });
  };
  const shot = (name: string) => page.screenshot(join(SHOTS, `oidc-${name}.png`));
  const shown = `document.getElementById("ways")?.hidden === false`;
  /** Goes to `path` from another page of the same origin, with `kept` in the tab: `open` waits for a page that stays. */
  async function go(path: string, kept: Record<string, string> = {}): Promise<void> {
    await page.open(url(`${PATH}?error=none`));
    await page.wait(shown);
    await page.evaluate(`(() => {
      Object.assign(sessionStorage, ${JSON.stringify(kept)});
      setTimeout(() => location.assign(${JSON.stringify(url(path))}));
    })()`);
  }

  /** Comes back from the provider as `sub`, who is in `groups`, to end a login this tab started. */
  async function comeBack(sub: string, groups: readonly string[], open = "/"): Promise<void> {
    idp.claims = { sub, name: sub, preferred_username: sub, groups };
    const { state } = await begin();
    const kept = { "fireproof.oidc.state": state, "fireproof.oidc.open": url(open) };
    await go(`${PATH}?state=${state}&code=c`, kept);
  }

  it("draws its buttons as Roam's, in both schemes and on a phone", async () => {
    await offer({ idp: { title: "Kanidm" }, two: { title: "Another Provider With A Long Name" } });
    for (const [name, viewport] of Object.entries({ desktop: DESKTOP, phone: PHONE }))
      for (const scheme of ["light", "dark"] as const) {
        await page.size(viewport);
        await page.colorScheme(scheme);
        await page.open(url("/"));
        await page.wait(`document.querySelectorAll(".fireproof-oidc button").length === 2`);
        await shot(`signed-out-${name}-${scheme}`);
        const { border, fill } = await page.evaluate<{ border: string; fill: string }>(`(() => {
          const { borderTopWidth, backgroundColor } = getComputedStyle(document.querySelector(".fireproof-oidc button"));
          return { border: borderTopWidth, fill: backgroundColor };
        })()`);
        assert.equal(border, "0px");
        assert.notEqual(fill, "rgba(0, 0, 0, 0)", "Roam's tokens are gone from the page");
        for (const each of ["button:first-child", "button:last-child"]) {
          const { x, width } = await page.box(`.fireproof-oidc ${each}`);
          assert.ok(x >= 8 && x + width <= viewport.width - 8, `${each} on a ${name}`);
        }
      }
  });

  it("goes to the provider by itself, and stays when asked for the other ways", async () => {
    idp.down = new TypeError("fetch failed");
    // The provider's document is kept a while: a changed entry asks for it again.
    await configure({ idp: { ...people(ROLES).idp, title: "Kanidm again" } });
    await offer({ idp: { autoRedirect: true, title: "Kanidm" } });
    await go("/w/pi");
    await page.wait(shown);
    assert.equal(await page.text("#status"), "Kanidm again can't be reached.");
    await page.click("#other");
    await page.wait(
      `location.pathname === "/" && document.querySelector(".fireproof-oidc button")`,
    );
    await page.click(".fireproof-oidc button");
    await page.wait(shown);
    await page.back();
    await page.wait(
      `location.pathname === "/" && document.querySelector(".fireproof-oidc button")`,
    );
  });

  it("signs in, and again by itself once the sign-in ended by its age", async () => {
    await offer({ idp: { autoRedirect: true, title: "Kanidm" } });
    await comeBack("viv", ["viewers"], "/?here=1");
    await page.wait(`location.search === "?here=1" && document.readyState === "complete"`);
    const id = await page.evaluate<string>(
      `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}).split(".")[0]`,
    );
    const ends = await page.evaluate<string>(`localStorage.getItem("fireproof.oidc.ends")`);
    assert.equal(JSON.parse(ends).signIn, id);
    assert.equal(await page.evaluate(`document.querySelector(".pi-roam-signed-out")`), null);

    // Its time is over, for the page and then for the server.
    const past = JSON.stringify({ signIn: id, at: 0 });
    await page.evaluate(`localStorage.setItem("fireproof.oidc.ends", ${JSON.stringify(past)})`);
    idp.down = new TypeError("fetch failed");
    await configure({ idp: { ...people(ROLES).idp, title: "Kanidm once more" } });
    const { person } = (await find("viv"))!;
    await asServer(async (ctx) =>
      (await ctx.get(SignIns, {})).revokeOf({ persons: [person] }, ctx),
    );
    await page.wait(`location.pathname === ${JSON.stringify(PATH)}`);
  });

  it("says who was refused, and leads out of it", async () => {
    for (const [name, viewport] of Object.entries({ desktop: DESKTOP, phone: PHONE })) {
      await page.size(viewport);
      await page.colorScheme(name === "phone" ? "dark" : "light");
      await comeBack("bob@example.com", []);
      await page.wait(shown);
      await shot(`refused-${name}`);
      assert.match(await page.text("#status"), /signed you in as bob@example\.com/);
      assert.equal(
        await page.evaluate(`document.querySelector("#leave a").href`),
        "https://idp.test/",
      );
      assert.equal(
        await page.evaluate(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`),
        null,
      );
    }
  });

  it("finds the stylesheets it borrows from Roam", async () => {
    const page = signInPage({ name: "idp", settings: KANIDM }, "n");
    const sheets = [...page.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map(([, href]) => href!);
    assert.equal(sheets.length, 3);
    for (const sheet of sheets) assert.equal(await statusOf(sheet), 200, sheet);
    assert.match(
      await (await get("/tokens.css")).text(),
      /--semantic-color-background-fill-primary\b/,
    );
  });
});
