/**
 * Stdio MCP server exposing `wt_list`, `wt_new`, `wt_close`, and `wt_land` to Antigravity.
 */
import { execFile } from "node:child_process";
import { errorResult, textResult } from "@agents/agy/mcp-core.ts";
import { serveMcpStdio } from "@agents/agy/stdio.ts";
import { leadingDash, newWorktree, type Run, WT_TIMEOUT } from "../lib/wt.ts";

const run: Run = (argv, init) =>
  new Promise((resolve) =>
    execFile(
      argv[0]!,
      argv.slice(1),
      { cwd: init?.cwd, encoding: "utf8", timeout: init?.timeoutMs ?? WT_TIMEOUT },
      (error, stdout, stderr) =>
        resolve({
          exitCode: !error ? 0 : typeof error.code === "number" ? error.code : -1,
          stdout,
          stderr: error && typeof error.code !== "number" ? stderr || error.message : stderr,
        }),
    ),
  );

const cwdOf = (args: Record<string, unknown>) =>
  typeof args.cwd === "string" && args.cwd ? args.cwd : process.cwd();

serveMcpStdio({
  info: {
    name: "worktree",
    version: typeof __PLUGIN_VERSION__ !== "undefined" ? __PLUGIN_VERSION__ : "0.0.0",
  },
  tools: [
    {
      name: "wt_list",
      description: "List git worktrees managed by wt in the repository.",
      inputSchema: {
        type: "object",
        properties: {
          cwd: { type: "string", description: "Optional repository directory." },
        },
      },
      async execute(args) {
        const res = await run(["wt", "list"], { cwd: cwdOf(args), timeoutMs: WT_TIMEOUT });
        if (!res) return errorResult("wt list did not answer");
        if (res.exitCode !== 0) return errorResult(res.stderr.trim() || "wt list failed");
        return textResult(res.stdout.trim() || "(no worktrees)");
      },
    },
    {
      name: "wt_new",
      description:
        "Create or reopen a git worktree via `wt new` and verify its folder holds the requested branch.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Branch / worktree name." },
          base: { type: "string", description: "Optional base ref for a new worktree." },
          cwd: { type: "string", description: "Optional repository directory." },
        },
        required: ["name"],
      },
      async execute(args) {
        const name = typeof args.name === "string" ? args.name.trim() : "";
        const base =
          typeof args.base === "string" && args.base.trim() ? args.base.trim() : undefined;
        if (!name) return errorResult("name is required");
        const dash = leadingDash(name, base);
        if (dash) return errorResult(dash);
        const opened = await newWorktree(run, { name, base, cwd: cwdOf(args) });
        if ("path" in opened) return textResult(opened.path);
        if ("failed" in opened) return errorResult(opened.failed.stderr || "wt new failed");
        const { path, branch } = opened.mismatch;
        return errorResult(
          `The worktree ${path} ${branch ? `holds ${branch}` : "is on a detached HEAD"}, not ${name}`,
        );
      },
    },
    {
      name: "wt_close",
      description:
        "Close a worktree with `wt close` (preserves uncommitted work on its branch rather than discarding it).",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Worktree name or path to close." },
          cwd: { type: "string", description: "Optional repository directory." },
        },
        required: ["name"],
      },
      async execute(args) {
        const name = typeof args.name === "string" ? args.name.trim() : "";
        if (!name) return errorResult("name is required");
        const dash = leadingDash(name);
        if (dash) return errorResult(dash);
        const res = await run(["wt", "close", name], { cwd: cwdOf(args), timeoutMs: WT_TIMEOUT });
        if (!res) return errorResult("wt close did not answer");
        if (res.exitCode !== 0) return errorResult(res.stderr.trim() || "wt close failed");
        return textResult(res.stdout.trim() || `Closed ${name}`);
      },
    },
    {
      name: "wt_land",
      description: "Land a worktree branch into the primary checkout with `wt land`.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Worktree name to land." },
          cwd: { type: "string", description: "Optional primary checkout directory." },
        },
        required: ["name"],
      },
      async execute(args) {
        const name = typeof args.name === "string" ? args.name.trim() : "";
        if (!name) return errorResult("name is required");
        const dash = leadingDash(name);
        if (dash) return errorResult(dash);
        const res = await run(["wt", "land", name], { cwd: cwdOf(args), timeoutMs: WT_TIMEOUT });
        if (!res) return errorResult("wt land did not answer");
        if (res.exitCode !== 0) return errorResult(res.stderr.trim() || "wt land failed");
        return textResult(res.stdout.trim() || `Landed ${name}`);
      },
    },
  ],
});
