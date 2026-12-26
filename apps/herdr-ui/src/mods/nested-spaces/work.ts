// Background IO and state tracking for the sidebar:
// git status/diff/landing checks, folder watches, GitHub PR lookups, `wt list` left-behind counts,
// machine polling & reconnects, automatic space naming, and agent/bg timers.
import type { Context } from "gpui-kit";
import {
  agents,
  exec,
  hc,
  machines,
  panes,
  run,
  spaces,
  terminals,
  watchFolder,
  window,
  type FolderWatch,
  type PaneInfo,
  type SpaceInfo,
} from "herdr";
import { loadMachine } from "../../shared/machine-load.ts";
import { writeStorage } from "../../shared/storage.ts";
import { windowsHere } from "../../shared/windows.ts";
import { clean } from "./child-row.ts";
import { failedBg, statusOf } from "./chips.ts";
import { landingOf } from "./landing.ts";
import { SETTLE_IN, where } from "./model.pure.ts";
import { repoNames } from "./repo-names.ts";
import {
  afterFailedCheck,
  all,
  atOnce,
  dropGone,
  dropWatches,
  leftBehind,
  repoName,
} from "./sidebar-logic.ts";
import type { MachineInfo, SidebarState, SidebarTerminal } from "./types.ts";

// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 10000;
// Places looked at together: a few hundred spaces at once would run out of open files.
const AT_ONCE = 6;
// How long a failed bg task stays listed, from when this sidebar first saw it fail.
const FAILED_FOR = 60000;
const PR_EVERY = 120000;
// Asking wt about every worktree takes seconds of work: seldom, and not while starting up.
export const WT_EVERY = 1800000;
export const WT_FIRST = 20000;

interface GhPrJson {
  number: number;
  state: string;
  isDraft: boolean;
  title: string;
  url: string;
  statusCheckRollup?: { conclusion?: string; state?: string }[];
}

export class SidebarWork {
  private readonly state: SidebarState;

  constructor(state: SidebarState) {
    this.state = state;
  }

  /** Periodic 250ms tick; skips idle work while the window is hidden (`visible === false`). */
  checkNew(cx: Context): void {
    if (window()?.visible === false) return;
    const now = Date.now();
    const sp = spaces();
    let waiting = false;
    for (const s of sp) {
      this.state.seen[s.id] ??= now;
      if (now - this.state.seen[s.id]! < SETTLE_IN + 250) waiting = true;
    }
    const ps = panes();
    const due = this.due(now, sp, ps);
    if (due.size) this.refreshGit(due, cx);
    this.nameSpaces(now, sp, ps);
    this.trackFailures(now, cx);
    this.trackSince(now);
    this.duePrs(now, cx);
    this.countLeftBehind(now, cx);
    // Ages on blocked and finished rows count up by the minute.
    if (waiting || now - this.state.tick > 30000) {
      this.state.tick = now;
      cx.notify();
    }
  }

  /** Names each unnamed space after its repo for every client of the core doc. */
  nameSpaces(now: number, sp: readonly SpaceInfo[], ps: readonly PaneInfo[]): void {
    if (!sp.length) return; // not loaded yet: keep what was given
    const repoOf = (s: SpaceInfo): string | null | undefined => {
      const key = where(s, ps);
      if (!(key in this.state.git) || this.state.unsure.has(key)) return undefined;
      return this.state.git[key]?.name ?? null;
    };
    const { renames, given } = repoNames(sp, repoOf, this.state.given, now);
    for (const r of renames) {
      const sent = this.state.renaming[r.id];
      if (sent?.name === r.name && now - sent.at < 5000) continue;
      this.state.renaming[r.id] = { name: r.name, at: now };
      run("space.rename", { id: r.id, name: r.name });
    }
    const saved = JSON.stringify(given);
    if (saved !== JSON.stringify(this.state.given)) {
      this.state.given = given;
      localStorage.setItem("spaces.named", saved);
    }
  }

  /** Times bg task failures from when the sidebar first observed them. */
  trackFailures(now: number, cx: Context): void {
    const terms = terminals() as unknown as SidebarTerminal[];
    if (!terms.length) return; // not loaded yet: keep the clocks
    const failed = new Set(
      terms.filter((k) => k.state === "live" && failedBg(k)).map((k) => k.address),
    );
    let changed = false;
    for (const address of Object.keys(this.state.failedAt))
      if (!failed.has(address)) {
        delete this.state.failedAt[address];
        changed = true;
      }
    for (const address of failed)
      if (!(address in this.state.failedAt)) {
        this.state.failedAt[address] = now;
        changed = true;
      }
    if (changed) writeStorage(localStorage, "bg.failedAt", this.state.failedAt);
    const expired = [...failed].filter(
      (address) => now - (this.state.failedAt[address] ?? now) >= FAILED_FOR,
    );
    if (
      expired.length !== this.state.expired.size ||
      expired.some((a) => !this.state.expired.has(a))
    ) {
      this.state.expired = new Set(expired);
      cx.notify();
    }
  }

  /** Tracks when each agent entered its current status (fallback when Herdr's `since` is null). */
  trackSince(now: number): void {
    const list = agents();
    if (!list.length) return; // not loaded yet: keep the clocks
    let changed = false;
    const live = new Set<string>();
    for (const a of list) {
      live.add(a.address);
      const s = statusOf(a.status);
      if (this.state.since[a.address]?.s !== s) {
        this.state.since[a.address] = { s, at: now };
        changed = true;
      }
    }
    for (const address of Object.keys(this.state.since))
      if (!live.has(address)) {
        delete this.state.since[address];
        changed = true;
      }
    if (changed) writeStorage(localStorage, "status.since", this.state.since);
  }

  /** Determines which checkout keys need a git refresh right now. */
  due(now: number, sp: readonly SpaceInfo[], ps: readonly PaneInfo[]): Set<string> {
    const at: Record<string, string> = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(
      Object.values(at).filter((k) => Boolean((JSON.parse(k) as [string | null, string])[1])),
    );
    const spaceByTab = new Map(sp.flatMap((s) => s.tabs.map((tab) => [tab.id, s])));
    for (const p of ps) {
      const s = spaceByTab.get(p.tab);
      if (s && p.cwd) keys.add(JSON.stringify([s.machine ?? null, p.cwd]));
    }
    dropGone(keys, this.state.git, this.state.checked, this.state.unsure);
    const checkouts = Object.entries(this.state.git).filter(([, g]) => Boolean(g));
    dropGone(
      new Set(
        checkouts.map(([k, g]) =>
          JSON.stringify([(JSON.parse(k) as [string | null, string])[0], g!.top]),
        ),
      ),
      this.state.landings,
      this.state.landQueue,
    );
    this.unwatch();
    const result = new Set([...keys].filter((k) => !(k in this.state.git)));
    for (const [id, k] of Object.entries(at))
      if (this.state.at[id] && this.state.at[id] !== k && keys.has(k)) result.add(k);
    this.state.at = at;
    const busy: Record<string, boolean> = {};
    for (const p of ps) {
      const s = spaceByTab.get(p.tab);
      if (!p.terminal || !s) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.state.busy[p.pane] && !busy[p.pane]) {
        const key = p.cwd ? JSON.stringify([s.machine ?? null, p.cwd]) : at[s.id]!;
        this.sameRepo(key, keys).forEach((k) => result.add(k));
      }
    }
    this.state.busy = busy;
    for (const m of machines()) {
      if (!m.name) continue;
      const ready = m.layout === "ready";
      if (ready && this.state.ready[m.name] === false)
        for (const k of keys)
          if ((JSON.parse(k) as [string | null, string])[0] === m.name) result.add(k);
      this.state.ready[m.name] = ready;
    }
    if (window()?.active) {
      for (const k of keys) {
        const asks = Boolean(this.state.git[k]) || this.state.unsure.has(k);
        if (asks && now - (this.state.checked[k] ?? 0) > FALLBACK) result.add(k);
      }
    }
    return result;
  }

  /** `key` and other places in its repo (a commit there moves their ahead/behind). */
  sameRepo(key: string, keys: ReadonlySet<string>): string[] {
    const repo = this.state.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.state.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx: Context): void {
    if (window()?.visible === false && this.state.machines.length > 0) return;
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) {
          const parsed = JSON.parse(r.stdout) as { machines?: MachineInfo[] };
          this.state.machines = (parsed.machines ?? []).filter((m) => !m.temporary);
        }
      } catch {
        // Core unavailable or non-JSON output: keep previously known machines until next poll.
      }
      this.state.machineColors = (await loadMachine()).machineColors;
      cx.notify();
    });
  }

  reconnect(machine: MachineInfo, cx: Context): void {
    const name = machine.name;
    if (this.state.reconnecting[name]?.busy) return;
    const state = (this.state.reconnecting[name] ??= { machine, removed: false });
    state.busy = true;
    state.error = null;
    writeStorage(localStorage, "machines.reconnecting", this.state.reconnecting);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const ask = async (args: string[]) => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error: string | undefined;
            try {
              const body = JSON.parse(r.stdout || r.stderr) as { error?: { message?: string } };
              error = body.error?.message;
            } catch {
              // Error output wasn't JSON; fall back to raw stderr/stdout below.
            }
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          writeStorage(localStorage, "machines.reconnecting", this.state.reconnecting);
        }
        const args = ["machine", "add"];
        if (machine.via && machine.target) args.push("--via", machine.target);
        else if (machine.target) args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        delete this.state.reconnecting[name];
      } catch (e) {
        state.error = String((e as { message?: unknown })?.message ?? e);
        state.busy = false;
      }
      writeStorage(localStorage, "machines.reconnecting", this.state.reconnecting);
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  /** Serializes git refreshes, deduplicating places requested while a pass is running. */
  refreshGit(keys: Iterable<string>, cx: Context): void {
    for (const k of keys) this.state.pending.add(k);
    if (this.state.refreshing) return;
    this.state.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.state.pending.size) {
        const batch = [...this.state.pending];
        this.state.pending.clear();
        await atOnce(batch, AT_ONCE, (key) => this.check(key, cx));
      }
      this.unwatch();
      this.state.refreshing = false;
      cx.notify();
    });
  }

  /** Stops watching local repos no shown checkout references. */
  unwatch(): void {
    const used = new Set(
      Object.values(this.state.git)
        .filter((g): g is NonNullable<typeof g> => Boolean(g))
        .map((g) => JSON.parse(g.repo) as [string | null, string])
        .filter(([on]) => !on)
        .map(([, repo]) => repo),
    );
    for (const w of dropWatches(this.state.watching, used)) w?.cancel();
  }

  /** Fetches one checkout's git status, branch, ahead/behind, and diff against HEAD. */
  async check(key: string, cx: Context): Promise<void> {
    const [on, cwd] = JSON.parse(key) as [string | null, string];
    this.state.checked[key] = Date.now();
    this.state.unsure.delete(key);
    try {
      // Keep path reads separate: a folder name may itself contain a newline.
      const [r, common] = await all([
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      ] as const);
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        const no = /not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr);
        const left = afterFailedCheck(this.state.git[key], no);
        this.state.git[key] = left.facts;
        if (left.unsure) this.state.unsure.add(key);
        return;
      }
      const top = r.stdout.replace(/\n$/, "");
      const repo = common.stdout.replace(/\n$/, "");
      const [branch, counts, status, diff] = await all([
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
        exec("git", ["--no-optional-locks", "status", "--porcelain", "--untracked-files=normal"], {
          cwd,
          on,
        }),
        exec("git", ["diff", "--no-ext-diff", "--no-textconv", "--numstat", "HEAD", "--"], {
          cwd,
          on,
        }),
      ] as const);
      const name = repoName(repo);
      const [ahead = 0, behind = 0] =
        counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const diffResult =
        diff.code === 0
          ? diff
          : await exec(
              "git",
              ["diff", "--no-ext-diff", "--no-textconv", "--numstat", "--cached", "--"],
              { cwd, on },
            );
      const lines =
        diffResult.code === 0
          ? diffResult.stdout.split("\n").reduce(
              (total, line) => {
                const [added = "", removed = ""] = line.split("\t");
                if (/^\d+$/.test(added)) total.added += Number(added);
                if (/^\d+$/.test(removed)) total.removed += Number(removed);
                return total;
              },
              { added: 0, removed: 0 },
            )
          : null;
      this.state.git[key] = {
        top,
        name,
        lines,
        dirty: status.code === 0 ? Boolean(status.stdout.trim()) : null,
        branch:
          branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)",
        ahead,
        behind,
        repo: JSON.stringify([on, repo]),
        linked: repo !== `${top}/.git`,
      };
      if (!on) this.watch(repo, cx);
      this.state.landQueue.add(JSON.stringify([on, top]));
      this.refreshLandings(cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      const left = afterFailedCheck(this.state.git[key], false);
      this.state.git[key] = left.facts;
      this.state.unsure.add(key);
    }
  }

  /** Checks whether looked-at branches have landed in the default branch, one at a time. */
  refreshLandings(cx: Context): void {
    if (this.state.landBusy) return;
    this.state.landBusy = true;
    cx.spawn(async (cx) => {
      for (const key of this.state.landQueue) {
        this.state.landQueue.delete(key);
        const [on, top] = JSON.parse(key) as [string | null, string];
        const previous = this.state.landings[key];
        try {
          const git = (args: string[]) => exec("git", args, { cwd: top, on, timeout: 20000 });
          const landing = await landingOf(git, previous);
          if (landing === previous) continue;
          this.state.landings[key] = landing;
          cx.notify();
        } catch {
          // The machine is away: keep what it showed.
        }
      }
      this.state.landBusy = false;
    });
  }

  watch(repo: string, cx: Context): void {
    if (this.state.watching.has(repo)) return;
    this.state.watching.set(repo, null);
    cx.spawn(async (cx) => {
      let w: FolderWatch | null = null;
      try {
        for (;;) {
          if (!this.state.watching.has(repo)) return;
          w = watchFolder(repo);
          this.state.watching.set(repo, w);
          await w;
          if (this.state.watching.get(repo) !== w) return;
          const mine = JSON.stringify([null, repo]);
          this.refreshGit(
            Object.keys(this.state.git).filter((k) => this.state.git[k]?.repo === mine),
            cx,
          );
        }
      } catch {
        if (this.state.watching.get(repo) === w) this.state.watching.delete(repo);
      }
    });
  }

  /** Queries each drawn checkout's GitHub PR via `gh` every `PR_EVERY` while active. */
  duePrs(now: number, cx: Context): void {
    if (!window()?.active) return;
    for (const c of this.state.visible)
      if (
        !this.state.prQueue.some((q) => q.key === c.key) &&
        now - (this.state.prChecked[c.key] ?? 0) > PR_EVERY
      ) {
        this.state.prChecked[c.key] = now;
        this.state.prQueue.push(c);
      }
    if (!this.state.prQueue.length || this.state.prBusy) return;
    this.state.prBusy = true;
    cx.spawn(async (cx) => {
      while (this.state.prQueue.length) {
        const c = this.state.prQueue.shift()!;
        try {
          const r = await exec(
            "gh",
            ["pr", "view", c.branch, "--json", "number,state,isDraft,title,url,statusCheckRollup"],
            { cwd: c.top, on: c.on, timeout: 20000 },
          );
          if (r.code !== 0) this.state.prs[c.key] = null;
          else {
            const p = JSON.parse(r.stdout) as GhPrJson;
            const bad = ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED"];
            this.state.prs[c.key] =
              p.state === "CLOSED"
                ? null
                : {
                    number: p.number,
                    state: p.state,
                    draft: p.isDraft,
                    title: clean(p.title),
                    url: p.url,
                    failing: (p.statusCheckRollup ?? []).some((k) =>
                      bad.includes(k.conclusion || k.state || ""),
                    ),
                  };
          }
        } catch {
          // No gh there, or the machine is away: keep what it showed.
        }
        cx.notify();
      }
      this.state.prBusy = false;
    });
  }

  /** Counts landed, clean, idle worktrees via `wt` on each connected machine while active. */
  countLeftBehind(now: number, cx: Context): void {
    if (this.state.leftBusy || !window()?.active || now - this.state.leftAt < WT_EVERY) return;
    this.state.leftAt = now;
    this.state.leftBusy = true;
    cx.spawn(async (cx) => {
      // On Windows itself `wt` is Windows Terminal, which would open a window.
      const on: (string | null)[] = [
        ...(windowsHere() ? [] : [null]),
        ...this.state.machines.filter((k) => k.state === "connected").map((k) => k.name),
      ];
      const left: Record<string, number> = {};
      for (const name of on) {
        try {
          const r = await exec("wt", ["list", "--all", "--json"], { on: name, timeout: 60000 });
          const shown = new Set(
            Object.entries(this.state.git)
              .filter(
                ([k, g]) => Boolean(g) && (JSON.parse(k) as [string | null, string])[0] === name,
              )
              .map(([, g]) => g!.top),
          );
          // wt exits 1 when one repository could not be read; the rest is still there.
          const n = leftBehind(r.stdout, shown);
          if (n) left[name ?? ""] = n;
        } catch {
          // No wt there, or the machine is away.
        }
      }
      this.state.leftBehind = left;
      this.state.leftBusy = false;
      cx.notify();
    });
  }
}
