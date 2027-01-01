#!/usr/bin/env node
// Usage: capture.mjs <base-url> <out-dir> <steps.json>. Drives a throwaway headless chromium over CDP.
// Steps, in order: {"goto":"/path"}, {"wait":"text"}, {"set":"css selector","value":"text"},
// {"click":"button label","in":"optional css selector"}, {"shot":"name","text":"must be on the page"}.
// Exits 1 if text never appears or a click is ambiguous, so a blank page can't pass as a capture.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [base, out, stepsFile] = process.argv.slice(2);
if (!stepsFile) {
  console.error("usage: capture.mjs <base-url> <out-dir> <steps.json>");
  process.exit(2);
}
const steps = JSON.parse(readFileSync(stepsFile, "utf8"));
const TIMEOUT_MS = Number(process.env.CAPTURE_TIMEOUT_MS ?? 60_000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const absolute =
    process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
      : process.platform === "win32"
        ? [
            process.env.ProgramFiles &&
              join(process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"),
            process.env["ProgramFiles(x86)"] &&
              join(process.env["ProgramFiles(x86)"], "Google/Chrome/Application/chrome.exe"),
            process.env.LOCALAPPDATA &&
              join(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe"),
          ].filter(Boolean)
        : [];
  for (const path of absolute) {
    if (existsSync(path)) return path;
  }
  const names =
    process.platform === "darwin"
      ? ["chromium", "google-chrome"]
      : process.platform === "win32"
        ? ["chrome.exe", "chromium"]
        : ["chromium", "chromium-browser", "google-chrome"];
  const finder = process.platform === "win32" ? "where" : "which";
  for (const name of names) {
    if (spawnSync(finder, [name], { stdio: "ignore" }).status === 0) return name;
  }
  throw new Error("no Chromium/Chrome binary found (set CHROME_BIN)");
}

const chromeBin = findChrome();
const profile = mkdtempSync(join(tmpdir(), "onboard-capture-"));
let chrome;
let socket;
let code = 0;
let chromeExitError;
const pending = new Map();
const failPending = (error) => {
  for (const [id, entry] of pending) {
    clearTimeout(entry.timer);
    pending.delete(id);
    entry.reject(error);
  }
};

async function poll(what, read) {
  const end = Date.now() + TIMEOUT_MS;
  for (;;) {
    if (chromeExitError) throw chromeExitError;
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(200);
  }
}

try {
  // LD_LIBRARY_PATH from a dev shell can crash chromium on Linux
  const env = process.platform === "linux" ? { ...process.env, LD_LIBRARY_PATH: "" } : process.env;
  chrome = spawn(
    chromeBin,
    [
      "--headless",
      "--disable-gpu",
      "--no-first-run",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--window-size=1280,800",
      "about:blank",
    ],
    { env, stdio: "ignore" },
  );
  chrome.on("error", (error) => {
    chromeExitError = error;
    failPending(error);
  });
  chrome.on("exit", (exitCode, signal) => {
    const why = signal ? `signal ${signal}` : `code ${exitCode}`;
    chromeExitError = new Error(`chromium exited unexpectedly (${why})`);
    failPending(chromeExitError);
  });

  const port = await poll("chromium's debug port", () => {
    try {
      return readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0];
    } catch {
      return undefined;
    }
  });
  const pages = await poll("a page", () =>
    fetch(`http://127.0.0.1:${port}/json`)
      .then((r) => r.json())
      .then((list) => list.filter((t) => t.type === "page"))
      .then((list) => (list.length ? list : undefined))
      .catch(() => undefined),
  );
  if (chromeExitError) throw chromeExitError;

  socket = new WebSocket(pages[0].webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    let settled = false;
    const onExit = () => done(reject, chromeExitError ?? new Error("chromium exited"));
    const onError = (error) => done(reject, error);
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.off("exit", onExit);
      chrome.off("error", onError);
      fn(value);
    };
    const timer = setTimeout(
      () => done(reject, new Error("timed out connecting to CDP")),
      TIMEOUT_MS,
    );
    chrome.once("exit", onExit);
    chrome.once("error", onError);
    socket.onopen = () => done(resolve);
    socket.onerror = () => done(reject, chromeExitError ?? new Error("CDP socket error"));
    socket.onclose = () =>
      done(reject, chromeExitError ?? new Error("CDP socket closed before open"));
  });

  let seq = 0;
  socket.onmessage = (message) => {
    const data = JSON.parse(message.data);
    const entry = pending.get(data.id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(data.id);
    if (data.error) entry.reject(new Error(data.error.message ?? JSON.stringify(data.error)));
    else entry.resolve(data);
  };
  socket.onclose = () => failPending(chromeExitError ?? new Error("CDP socket closed"));
  socket.onerror = () => failPending(chromeExitError ?? new Error("CDP socket error"));

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (chromeExitError) {
        reject(chromeExitError);
        return;
      }
      if (socket.readyState !== WebSocket.OPEN) {
        reject(new Error(`CDP socket not open while calling ${method}`));
        return;
      }
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timed out calling CDP ${method}`));
      }, TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  const js = async (expression) => {
    const { result } = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails)
      throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 400));
    return result.result.value;
  };
  const hasText = (text) => js(`document.body.innerText.includes(${JSON.stringify(text)})`);
  const waitText = (text) =>
    poll(`"${text}" on the page`, () => hasText(text)).catch(async (error) => {
      const snippet = await js("document.body.innerText")
        .then((t) => `\npage text: ${t.slice(0, 500)}`)
        .catch(() => "");
      throw new Error(`${error.message}${snippet}`);
    });

  await send("Page.enable");
  await send("Runtime.enable");
  for (const step of steps) {
    if (step.goto !== undefined) {
      await send("Page.navigate", { url: new URL(step.goto, base).href });
    } else if (step.wait !== undefined) {
      await waitText(step.wait);
    } else if (step.set !== undefined) {
      const selector = JSON.stringify(step.set);
      await poll(`${step.set} to exist`, () => js(`!!document.querySelector(${selector})`));
      // the native setter and event are what React and similar frameworks listen to
      await js(`(() => {
        const el = document.querySelector(${selector});
        const proto = Object.getPrototypeOf(el);
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(step.value)});
        el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
      })()`);
    } else if (step.click !== undefined) {
      const root = step.in ? `document.querySelector(${JSON.stringify(step.in)})` : "document";
      const found = `[...(${root}?.querySelectorAll("button, a") ?? [])].filter((el) => el.innerText.trim() === ${JSON.stringify(step.click)} && !el.disabled)`;
      const count = await poll(`a "${step.click}" control`, () => js(`${found}.length`));
      if (count > 1)
        throw new Error(
          `${count} controls named "${step.click}": each may be its own route, so name one with "in"`,
        );
      await js(`${found}[0].click()`);
    } else if (step.shot !== undefined) {
      if (step.text !== undefined) await waitText(step.text);
      const { result } = await send("Page.captureScreenshot", { format: "png" });
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, `${step.shot}.png`), Buffer.from(result.data, "base64"));
      console.log(`${step.shot}.png`);
    } else {
      throw new Error(`unknown step ${JSON.stringify(step)}`);
    }
  }
} catch (error) {
  console.error(error.message);
  code = 1;
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) {
    chrome.kill("SIGTERM");
    await sleep(300);
  }
  rmSync(profile, { recursive: true, force: true });
}
process.exit(code);
