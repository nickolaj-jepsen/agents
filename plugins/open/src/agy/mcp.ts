/**
 * Stdio MCP server exposing `open_checkout` and `git_links` to Antigravity.
 */
import { spawn } from "node:child_process";
import { errorResult, textResult } from "@agents/agy/mcp-core.ts";
import { serveMcpStdio } from "@agents/agy/stdio.ts";
import { nodeHost as nodeShared } from "@agents/host/node.ts";
import { buildFolder, buildGit, menuText, pressRow, type PressHost } from "../lib/gather.ts";

function start(argv: string[], cwd?: string): Promise<boolean> {
  const [file, ...args] = argv;
  if (!file) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      const child = spawn(file, args, { cwd, detached: true, stdio: "ignore" });
      child.once("error", () => resolve(false));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

function makeHost(messages: string[]): PressHost {
  return {
    ...nodeShared(),
    report(problems) {
      for (const p of problems) messages.push(`open.json: ${p}`);
    },
    async copy(text) {
      messages.push(text);
      return { isCopied: true };
    },
    start,
    say(text) {
      messages.push(text);
    },
  };
}

const cwdOf = (args: Record<string, unknown>) =>
  typeof args.cwd === "string" && args.cwd ? args.cwd : process.cwd();

serveMcpStdio({
  info: {
    name: "open",
    version: typeof __PLUGIN_VERSION__ !== "undefined" ? __PLUGIN_VERSION__ : "0.0.0",
  },
  tools: [
    {
      name: "open_checkout",
      description: "List apps that can open a checkout directory, or launch one by id or label.",
      inputSchema: {
        type: "object",
        properties: {
          cwd: { type: "string", description: "Optional checkout directory." },
          app: { type: "string", description: "Optional app id or label to launch immediately." },
        },
      },
      async execute(args) {
        const messages: string[] = [];
        const host = makeHost(messages);
        const menu = await buildFolder(host, cwdOf(args));
        const app = typeof args.app === "string" ? args.app.trim().toLowerCase() : "";
        if (!app) {
          const prefix = messages.length ? `${messages.join("\n")}\n\n` : "";
          return textResult(`${prefix}${menuText(menu)}`);
        }
        const row = (menu.rows ?? []).find(
          (r) => r.id.toLowerCase() === app || r.label.toLowerCase() === app,
        );
        if (!row) return errorResult(`Unknown app "${args.app}".\n${menuText(menu)}`);
        await pressRow(host, row);
        return textResult(messages.join("\n") || `Opened ${row.label}.`);
      },
    },
    {
      name: "git_links",
      description:
        "List forge links (repository, branch, commit, PR) for a git checkout, or open one by id or label.",
      inputSchema: {
        type: "object",
        properties: {
          cwd: { type: "string", description: "Optional repository directory." },
          target: {
            type: "string",
            description: "Optional row id or label to open/copy immediately.",
          },
        },
      },
      async execute(args) {
        const messages: string[] = [];
        const host = makeHost(messages);
        const menu = await buildGit(host, cwdOf(args));
        const target = typeof args.target === "string" ? args.target.trim().toLowerCase() : "";
        if (!target) {
          const prefix = messages.length ? `${messages.join("\n")}\n\n` : "";
          return textResult(`${prefix}${menuText(menu)}`);
        }
        const row = (menu.rows ?? []).find(
          (r) => r.id.toLowerCase() === target || r.label.toLowerCase() === target,
        );
        if (!row) return errorResult(`Unknown link "${args.target}".\n${menuText(menu)}`);
        await pressRow(host, row);
        return textResult(messages.join("\n") || `Opened ${row.label}.`);
      },
    },
  ],
});
