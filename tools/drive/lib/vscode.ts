// Each command reconnects to the detached VS Code window over its saved DevTools port.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  Browser,
  CDPSession,
  ElementHandle,
  Frame,
  FrameLocator,
  Locator,
  Page,
} from "playwright-core";
import type { Pattern } from "./screen.ts";
import type { Target } from "./session.ts";
import type { VscodeSession as ScenarioVscodeSession } from "@agents/testkit/vscode.ts";
import {
  CLAUDE_TAB,
  CLAUDE_VIEW,
  connect,
  mark,
  sleep,
  STATE,
  type VscodeState,
} from "./vscode-launch.ts";

export {
  closeClaudeTab,
  fixedOf,
  launchVscode,
  mark,
  restartSession,
  stopVscode,
  waitForVscodeClose,
  type VscodeLaunch,
  type VscodeStart,
  type VscodeState,
} from "./vscode-launch.ts";

const NAMED: Record<string, string> = {
  enter: "Enter",
  escape: "Escape",
  esc: "Escape",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Delete",
  space: "Space",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
};
const MODIFIERS: Record<string, string> = {
  alt: "Alt",
  ctrl: "Control",
  control: "Control",
  meta: "Meta",
  cmd: "Meta",
  shift: "Shift",
};

/** "Enter", "Down", "a", "Ctrl+c", "Shift+Tab" as the chord Playwright's keyboard takes. */
function chord(spec: string): string {
  const parts = spec.split("+");
  const last = parts.length > 1 && parts.at(-1) === "" ? "+" : (parts.pop() as string);
  const mods = parts.map((m) => {
    const name = MODIFIERS[m.toLowerCase()];
    if (!name) throw new Error(`unknown modifier "${m}" in "${spec}"`);
    return name;
  });
  const named = NAMED[last.toLowerCase()];
  if (!named && [...last].length !== 1) throw new Error(`unknown key "${spec}"`);
  return [...mods, named ?? last].join("+");
}

const matcher = (p: Pattern) =>
  typeof p === "string" ? { text: p } : { re: p.source, flags: p.flags };

/**
 * What a shot takes: the window, the Claude panel (`panel`), or one mod pane by its name (`pane`):
 * the pane's frame, docked or above the prompt, cut where what it draws ends.
 */
export type Shot = { panel?: boolean; pane?: string };

/**
 * The box, in the webview's document, of the pane named `name`: from its frame's top (its title
 * and the plugin's mark) to the end of what its body draws, plus the body's own padding below. A
 * docked pane runs to the window's foot whatever it holds; the cut leaves the empty rest out.
 */
const paneBox = (name: string) => `(() => {
  const body = document.querySelector('[data-engine-site="Pane"][data-engine-pane=' + ${JSON.stringify(JSON.stringify(name))} + ']');
  if (!body) return null;
  const frame = body.closest('[data-pane-fill], [data-engine-panes]') ?? body;
  const f = frame.getBoundingClientRect();
  let end = body.getBoundingClientRect().top;
  for (const e of body.querySelectorAll('*')) {
    if (getComputedStyle(e).visibility === 'hidden') continue;
    const r = e.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) end = Math.max(end, r.bottom);
  }
  end += parseFloat(getComputedStyle(body).paddingBottom) || 0;
  const bottom = Math.min(f.bottom, Math.ceil(end) + 1);
  return { x: f.x, y: f.y, width: f.width, height: bottom - f.y };
})()`;

/** A VS Code window with the Claude tab open, and the calls to look at it and drive it. */
export class VscodeSession implements ScenarioVscodeSession {
  readonly runDir: string;
  readonly state: VscodeState;
  private browser: Browser;
  private page: Page;
  /** The Claude webview's document, found again on each call: a reload replaces the frame. */
  private view: FrameLocator;
  private panel: Locator;
  private cdp?: CDPSession;
  /** Device pixels per CSS pixel the window is photographed at; the layout is the same at any. */
  private scale = 1;
  private constructor(
    runDir: string,
    state: VscodeState,
    browser: Browser,
    page: Page,
    webview: string,
  ) {
    this.runDir = runDir;
    this.state = state;
    this.browser = browser;
    this.page = page;
    const outer = `iframe.webview[name="${webview}"]`;
    this.panel = page.locator(outer);
    this.view = page.frameLocator(outer).frameLocator("#active-frame");
  }

  /** Connects to the window a `launchVscode` left in `runDir`, opening the Claude tab if needed. */
  static async attach(runDir: string): Promise<VscodeSession> {
    const state = JSON.parse(readFileSync(join(runDir, STATE), "utf8")) as VscodeState;
    const { browser, page } = await connect(state.port);
    try {
      // The Claude tab's webview is the one on screen. A window can hold another, hidden: a
      // second Claude tab, or the one a reload closed, still going.
      const shownView = () =>
        page.evaluate<string | null>(`(() => {
          let best = null;
          for (const f of document.querySelectorAll(${JSON.stringify(CLAUDE_VIEW)})) {
            const r = f.getBoundingClientRect();
            if (r.width < 50 || r.height < 50 || getComputedStyle(f).visibility === 'hidden') continue;
            if (!best || r.width * r.height > best.area) best = { area: r.width * r.height, id: f.name || f.id };
          }
          return best && best.id;
        })()`);
      let view = await shownView();
      if (!view) {
        // A key sent before the workbench is up goes nowhere.
        await page
          .locator(".monaco-workbench .part.editor")
          .waitFor({ state: "attached", timeout: 60_000 });
        mark("attach: workbench DOM ready");
        // A press before the extension has activated is lost; its status bar entry says it has.
        await page
          .locator('[id="Anthropic.claude-code"]')
          .waitFor({ state: "attached", timeout: 30_000 });
        mark("attach: extension active");
        // Ctrl+Shift+Escape opens the Claude tab. A slow start can still lose the press, so it is
        // sent again after 5 s with no Claude tab in the workbench (and not once there is one, or a
        // second tab opens), and the webview is looked for in between.
        const tab = page.locator(CLAUDE_TAB);
        const until = Date.now() + 60_000;
        let sent = 0;
        while (!view && Date.now() < until) {
          if (Date.now() - sent > 5000 && (await tab.count()) === 0) {
            await page.keyboard.press("Control+Shift+Escape");
            sent = Date.now();
          }
          await sleep(200);
          view = await shownView();
        }
        mark("attach: Claude tab open");
        if (!view) throw new Error("the Claude tab did not open (is the extension installed?)");
        // Ctrl+B hides the explorer, so the tab has the whole width and a resize reflows it the same
        // way. It toggles: a reload's new tab finds it hidden already.
        const box = await page.locator("#workbench\\.parts\\.sidebar").boundingBox();
        if ((box?.width ?? 0) > 0) {
          await page.keyboard.press("Control+b");
          await sleep(500);
        }
      }
      mark("attach: explorer hidden");
      const session = new VscodeSession(runDir, state, browser, page, view);
      // The webview is ready once its document holds the prompt.
      await session.wait(/\S/, { timeout: 60_000 });
      mark("attach: webview has text");
      if (state.size) await session.applySize(state.size);
      return session;
    } catch (error) {
      await browser.close();
      throw error;
    }
  }

  /** Lets go of the window, which stays open. */
  close() {
    void this.browser.close().catch(() => undefined);
  }

  /** The Claude webview's frame, to run script in. */
  private async frame(): Promise<Frame> {
    const frame = await (await this.view.owner().elementHandle({ timeout: 5000 })).contentFrame();
    if (!frame) throw new Error("the Claude webview is not on screen");
    return frame;
  }

  /** `js`, an expression, evaluated in the Claude webview's document. */
  async evalInView<T = unknown>(js: string): Promise<T> {
    return (await this.frame()).evaluate<T>(`(${js})`);
  }

  /** The visible text of the Claude webview. */
  async text(): Promise<string> {
    try {
      return await this.view.locator("body").innerText({ timeout: 2000 });
    } catch {
      return "";
    }
  }

  /** Until the webview shows the text or pattern (or, with `gone`, stops showing it). */
  async wait(pattern: Pattern, o: { gone?: boolean; timeout?: number } = {}) {
    const until = Date.now() + (o.timeout ?? 15_000);
    let last = "";
    for (;;) {
      last = await this.text();
      const has = typeof pattern === "string" ? last.includes(pattern) : pattern.test(last);
      if (has !== !!o.gone) return;
      if (Date.now() > until)
        throw new Error(
          `timed out waiting for ${o.gone ? "no " : ""}${pattern}; the view shows:\n${last}`,
        );
      await sleep(150);
    }
  }

  /** Be still: the text unchanged for `quiet` ms. */
  async settle(quiet = 400, timeout = 5000) {
    const until = Date.now() + timeout;
    let last = await this.text();
    let since = Date.now();
    while (Date.now() < until && Date.now() - since < quiet) {
      await sleep(80);
      const now = await this.text();
      if (now !== last) {
        last = now;
        since = Date.now();
      }
    }
  }

  /**
   * The visible element whose own text matches, as a handle. Buttons, links and the like come
   * first, then any element; within each, an exact text before a partial one, then document order.
   */
  private async locate(t: Target): Promise<{ el: ElementHandle; label: string } | undefined> {
    const spec = typeof t === "object" && !(t instanceof RegExp) ? t : { text: t, nth: 0 };
    const m = matcher(spec.text);
    const handle = await (
      await this.frame()
    ).evaluateHandle(`(() => {
      const doc = document;
      const m = ${JSON.stringify(m)};
      const hit = (s) => m.re !== undefined ? new RegExp(m.re, m.flags).test(s) : s.includes(m.text);
      const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const s = doc.defaultView.getComputedStyle(el);
        return s.visibility !== 'hidden' && s.display !== 'none';
      };
      const ACTIVE = 'button, a, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], summary';
      const exact = (s) => m.re === undefined && s === m.text;
      const seen = new Set(); const tiers = [[], [], [], []];
      for (const el of doc.querySelectorAll('*')) {
        const ownText = el.matches('button, a, [role=button], summary') ? (el.innerText || '').trim() : own(el);
        const label = el.getAttribute('aria-label') || '';
        const placeholder = el.getAttribute('placeholder') || '';
        if (!(hit(ownText) || exact(label) || hit(placeholder) || (!ownText && hit(label)))) continue;
        const target = el.closest(ACTIVE) || el;
        if (seen.has(target) || !visible(target)) continue;
        seen.add(target);
        // Buttons and links before other elements, and within each an exact text before a part of one.
        tiers[(target.matches(ACTIVE) ? 0 : 2) + (exact(ownText) ? 0 : 1)].push(target);
      }
      const el = tiers.flat()[${spec.nth ?? 0}];
      return { el: el ?? null, label: el ? (el.innerText || own(el) || '').trim().slice(0, 40) : '' };
    })()`);
    const el = (await handle.getProperty("el")).asElement();
    if (!el) return undefined;
    return { el, label: (await (await handle.getProperty("label")).jsonValue()) as string };
  }

  /** `locate`, looking for a moment: the element may still be drawing. */
  private async find(t: Target, verb: string) {
    const spec = typeof t === "object" && !(t instanceof RegExp) ? t : { text: t, nth: 0 };
    for (let i = 0; i < 20; i++) {
      const found = await this.locate(t);
      if (found) return found;
      await sleep(150);
    }
    throw new Error(`nothing visible to ${verb} for ${spec.text} (nth ${spec.nth ?? 0})`);
  }

  /** Click the visible element whose own text matches; `{text, nth}` picks a later one. */
  async click(t: Target, clicks = 1): Promise<string> {
    const { el, label } = await this.find(t, "click");
    await el.click({ clickCount: clicks, timeout: 5000 });
    await this.settle();
    return label;
  }

  /** Move the pointer onto the element, as `click` finds it. */
  async hover(t: Target) {
    const { el } = await this.find(t, "hover");
    await el.hover({ timeout: 5000 });
    await this.settle();
  }

  /** Literal characters into the focused field; the message input when none is. */
  async type(text: string) {
    const editable = await (
      await this.frame()
    ).evaluate<boolean>(`(() => {
      const a = document.activeElement;
      return !!a && (a.isContentEditable || ['INPUT', 'TEXTAREA'].includes(a.tagName));
    })()`);
    if (!editable) {
      // A new tab's input can draw a moment after the rest of its page: look for a few seconds.
      try {
        await this.view.locator('[aria-label="Message input"]').click({ timeout: 5000 });
      } catch {
        throw new Error("the message input is not on screen");
      }
      await sleep(250);
    }
    await this.page.keyboard.insertText(text);
    await this.settle();
  }

  /** Named keys, in order: "Enter", "Escape", "Tab", "Down", "Ctrl+c", "a". */
  async press(keys: string | string[]) {
    for (const spec of Array.isArray(keys) ? keys : [keys]) {
      await this.page.keyboard.press(chord(spec));
      await sleep(60);
    }
    await this.settle();
  }

  /**
   * How many of a mod's pictures (its `Svg`, such as an icon) the panel shows as their alt text.
   * The host draws them off the page, in a frame of its own; until it has, or when it refuses, the
   * alt text stands in, beside the hidden `img` or marked `svgWaiting`.
   */
  async undrawn(): Promise<number> {
    return this.evalInView<number>(`[...document.images].filter((i) =>
      i.src.startsWith('data:image/svg+xml') && getComputedStyle(i).display === 'none').length +
      document.querySelectorAll('[class*="svgWaiting"]').length`).catch(() => 0);
  }

  /** A PNG of the window, or with `panel` of the Claude panel alone. */
  async shot(file: string, o: Shot = {}): Promise<string> {
    // Attaching re-applies the viewport, which redraws the panel; a shot taken at once catches
    // it blank.
    await this.settle(1000, 8000);
    // A new tab can take seconds to draw a mod's pictures.
    const until = Date.now() + 10_000;
    let left = 0;
    while ((left = await this.undrawn()) > 0 && Date.now() < until) await sleep(200);
    if (left > 0) console.error(`shot: ${left} picture(s) of the panel not drawn after 10 s`);
    const capture = () => this.capture(o);
    let data = await capture();
    for (let i = 0; i < 10; i++) {
      await sleep(400);
      const next = await capture();
      if (next.equals(data)) break;
      data = next;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
    return file;
  }

  /**
   * One PNG of the panel or window. Playwright's own screenshot ignores the scale of an override it
   * did not set, so the DevTools capture is used: at clip scale 1 it takes the override's device scale, clipped to the same box.
   */
  private async capture(o: Shot): Promise<Buffer> {
    let clip: { x: number; y: number; width: number; height: number } | null;
    if (o.pane) {
      const box = await this.evalInView<typeof clip>(paneBox(o.pane));
      const view = await this.panel.boundingBox();
      if (!box || !view) throw new Error(`the ${o.pane} pane is not on screen`);
      // The webview's document starts at the panel's corner.
      clip = { ...box, x: box.x + view.x, y: box.y + view.y };
      if (this.scale === 1) return this.page.screenshot({ type: "png", clip });
    } else if (this.scale === 1)
      return (o.panel ? this.panel : this.page).screenshot({ type: "png" });
    else if (o.panel) clip = await this.panel.boundingBox();
    else {
      const [width, height] = await this.viewport();
      clip = { x: 0, y: 0, width, height };
    }
    if (!clip) throw new Error("the Claude panel is not on screen");
    const { data } = (await (
      await this.emulation()
    ).send("Page.captureScreenshot", {
      format: "png",
      clip: { ...clip, scale: 1 },
    })) as { data: string };
    return Buffer.from(data, "base64");
  }

  /**
   * Sets the window's size by overriding the page's viewport: cage keeps the output at 1280x720
   * whatever is asked of it. The override lasts as long as this connection, so the size is saved
   * in the run's state and `attach` applies it again.
   */
  async resize(width: number, height: number) {
    await this.applySize([width, height]);
    writeFileSync(
      join(this.runDir, STATE),
      JSON.stringify({ ...this.state, size: [width, height] }),
    );
    this.state.size = [width, height];
    await this.settle(600, 6000);
  }

  async useWindowSize() {
    if (!this.state.size) return;
    await (await this.emulation()).send("Emulation.clearDeviceMetricsOverride");
    delete this.state.size;
    writeFileSync(join(this.runDir, STATE), JSON.stringify(this.state));
  }

  /**
   * The raw DevTools session the size goes through: an override is undone only by the session that
   * set it, and Playwright keeps no way back to the window's own size.
   */
  private async emulation() {
    this.cdp ??= await this.page.context().newCDPSession(this.page);
    return this.cdp;
  }

  /**
   * Photographs at `scale` device pixels per CSS pixel from now on, at the window's size, which is
   * all the layout depends on. Without a size of its own the window's current viewport is pinned,
   * as the override is the only way to a scale; `useWindowSize` lets it go.
   */
  async setScale(scale: number) {
    if (scale === this.scale) return;
    this.scale = scale;
    if (scale === 1 && !this.state.size) {
      await (await this.emulation()).send("Emulation.clearDeviceMetricsOverride");
      return;
    }
    const [width, height] = this.state.size ?? (await this.viewport());
    await this.applySize([width, height]);
    await this.settle(600, 6000);
  }

  private async viewport(): Promise<[number, number]> {
    return this.page.evaluate<[number, number]>("[window.innerWidth, window.innerHeight]");
  }

  private async applySize([width, height]: [number, number]) {
    await (
      await this.emulation()
    ).send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: this.scale,
      mobile: false,
    });
  }
}
